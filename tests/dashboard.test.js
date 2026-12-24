const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createDashboardRouter } = require('../src/routes/dashboard');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function makeApp() {
  const records = new Map([
    ['user-a', {
      profile: { id: 'user-a', name: 'User A' },
      profileCompleteness: { percent: 100, missing: [] },
      recentCases: [{ id: 'case-a', title: 'Private case A' }],
      savedCases: [{ id: 'saved-a', title: 'Saved case A' }],
      progress: { casesCompleted: 2, quizScores: [80], streak: 3 },
      notifications: [{ id: 'notice-a', title: 'Notice A', read_at: null }]
    }],
    ['user-b', {
      profile: { id: 'user-b', name: 'User B' },
      profileCompleteness: { percent: 50, missing: ['institution'] },
      recentCases: [{ id: 'case-b', title: 'Private case B' }],
      savedCases: [{ id: 'saved-b', title: 'Saved case B' }],
      progress: { casesCompleted: 7, quizScores: [95], streak: 8 },
      notifications: [{ id: 'notice-b', title: 'Notice B', read_at: null }]
    }]
  ]);
  const repository = {
    requestedUserIds: [],
    async overview(userId) {
      this.requestedUserIds.push(userId);
      return records.get(userId);
    },
    async cases(userId) {
      return { recent: records.get(userId).recentCases, saved: records.get(userId).savedCases };
    },
    async notifications(userId) {
      return { notifications: records.get(userId).notifications };
    }
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/dashboard', createDashboardRouter({
    authService: {
      async authenticate(token) {
        if (token === 'session-a') return { id: 'user-a', role: 'student' };
        if (token === 'session-b') return { id: 'user-b', role: 'professional' };
        return null;
      }
    },
    dashboardRepository: repository
  }));
  app.dashboardRepository = repository;
  return app;
}

function session(app, token) {
  return request(app).get('/v1/dashboard').set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
}

test('dashboard endpoints require authentication', async () => {
  const app = makeApp();
  const response = await request(app).get('/v1/dashboard');
  assert.equal(response.status, 401);
});

test('dashboard overview and sub-endpoints return only the authenticated user data', async () => {
  const app = makeApp();
  const a = await session(app, 'session-a');
  const b = await session(app, 'session-b');

  assert.equal(a.status, 200);
  assert.equal(a.body.profile.id, 'user-a');
  assert.deepEqual(a.body.recentCases.map((item) => item.title), ['Private case A']);
  assert.ok(!JSON.stringify(a.body).includes('Private case B'));

  assert.equal(b.status, 200);
  assert.equal(b.body.profile.id, 'user-b');
  assert.deepEqual(b.body.recentCases.map((item) => item.title), ['Private case B']);
  assert.ok(!JSON.stringify(b.body).includes('Private case A'));

  const aCases = await request(app).get('/v1/dashboard/cases')
    .set('Cookie', `${SESSION_COOKIE_NAME}=session-a`);
  const bNotifications = await request(app).get('/v1/dashboard/notifications')
    .set('Cookie', `${SESSION_COOKIE_NAME}=session-b`);
  assert.deepEqual(aCases.body.recent.map((item) => item.title), ['Private case A']);
  assert.deepEqual(bNotifications.body.notifications.map((item) => item.title), ['Notice B']);
  assert.deepEqual(app.dashboardRepository.requestedUserIds, ['user-a', 'user-b']);
});

test('dashboard has no cross-user identifier parameter', async () => {
  const app = makeApp();
  const response = await request(app).get('/v1/dashboard?userId=user-b')
    .set('Cookie', `${SESSION_COOKIE_NAME}=session-a`);
  assert.equal(response.status, 200);
  assert.equal(response.body.profile.id, 'user-a');
});
