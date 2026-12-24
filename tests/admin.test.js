const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createAdminRouter, csv } = require('../src/routes/admin');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function makeApp() {
  const audited = [];
  const repository = {
    audited,
    async users() { return { items: [{ id: '1', email: 'learner@example.test' }], page: 1, limit: 25, total: 1 }; },
    async verifications() { return { items: [{ id: 'v1', status: 'pending' }], page: 1, limit: 25, total: 1 }; },
    async reviewVerification(id, actorId, status, reason) { return { id, actorId, status, reason }; },
    async reports() { return { items: [{ id: 'r1', reason: 'unsafe' }], page: 1, limit: 25, total: 1 }; },
    async updateReport(id, status, actorId) { return { id, status, actorId }; },
    async content() { return { items: [], page: 1, limit: 25 }; },
    async updateContent(kind, id, fields) { return { kind, id, ...fields }; },
    async aiSessions() { return { items: [{ id: 'a1', thumbs_down: true }], page: 1, limit: 25 }; },
    async reviewAiSession(id, actorId, correctedAnswer, note) { return { id, actorId, correctedAnswer, note }; },
    async knowledgeQueue() { return { items: [], page: 1, limit: 25 }; },
    async analytics() { return { usersByDiscipline: [], usersByCountry: [], cases: 2, aiUsage: 3, errorRate: 0.1 }; },
    async auditLogs() { return { items: [{ id: 'l1', action: 'verification_review' }], page: 1, limit: 25 }; },
    async export(kind) { return kind === 'users' ? [{ id: '1', email: 'learner@example.test' }] : null; },
    async audit(actorId, action, entityType, entityId, metadata) {
      audited.push({ actorId, action, entityType, entityId, metadata });
    }
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/admin', createAdminRouter({
    authService: {
      async authenticate(token) {
        if (token === 'student') return { id: 'student-id', role: 'student' };
        if (token === 'moderator') return { id: 'moderator-id', role: 'moderator' };
        if (token === 'admin') return { id: 'admin-id', role: 'admin' };
        return null;
      }
    },
    repository
  }));
  app.adminRepository = repository;
  return app;
}

test('admin routes reject unauthenticated and student users', async () => {
  const app = makeApp();
  assert.equal((await request(app).get('/v1/admin/users')).status, 401);
  assert.equal((await request(app).get('/v1/admin/users')
    .set('Cookie', `${SESSION_COOKIE_NAME}=student`)).status, 403);
});

test('moderators can use permitted queues and admins can review verifications', async () => {
  const app = makeApp();
  const users = await request(app).get('/v1/admin/users')
    .set('Cookie', `${SESSION_COOKIE_NAME}=moderator`);
  assert.equal(users.status, 200);
  assert.equal(users.body.items[0].email, 'learner@example.test');

  const verification = await request(app)
    .patch('/v1/admin/verifications/v1')
    .set('Cookie', `${SESSION_COOKIE_NAME}=admin`)
    .send({ status: 'approved', reason: 'Document reviewed and valid' });
  assert.equal(verification.status, 200);
  assert.equal(app.adminRepository.audited[0].action, 'verification_review');
});

test('moderators cannot access admin-only verification, knowledge or analytics queues', async () => {
  const app = makeApp();
  for (const path of ['/v1/admin/verifications', '/v1/admin/knowledge-queue', '/v1/admin/analytics']) {
    const response = await request(app).get(path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=moderator`);
    assert.equal(response.status, 403);
  }
});

test('admins can update blog FAQ and practice case content and admin actions are audited', async () => {
  const app = makeApp();
  for (const kind of ['blog', 'faq', 'cases']) {
    const response = await request(app)
      .patch(`/v1/admin/content/${kind}/11111111-1111-4111-8111-111111111111`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=admin`)
      .send({ title: 'Updated' });
    assert.equal(response.status, 200);
  }
  assert.ok(app.adminRepository.audited.some((entry) => entry.action === 'content_update'));
});

test('CSV export escapes formula values and is downloadable', async () => {
  assert.equal(csv([{ id: '=2+2', email: 'a,"b"' }]), 'id,email\r\n\'=2+2,"a,""b"""');
  const app = makeApp();
  const response = await request(app).get('/v1/admin/export/users.csv')
    .set('Cookie', `${SESSION_COOKIE_NAME}=moderator`);
  assert.equal(response.status, 200);
  assert.match(response.headers['content-type'], /text\/csv/);
  assert.match(response.text, /learner@example\.test/);
  assert.equal(app.adminRepository.audited[0].action, 'admin_export');
});
