const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createLearningRouter } = require('../src/routes/learning');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function makeApp() {
  const repository = {
    async catalog() {
      return {
        tracks: [{ id: '11111111-1111-4111-8111-111111111111', discipline: 'nursing', title: 'Nursing', difficulty: 'beginner' }],
        cases: [{ id: '22222222-2222-4222-8222-222222222222', track_id: '11111111-1111-4111-8111-111111111111', title: 'Case', difficulty: 'beginner' }],
        quizzes: []
      };
    },
    async getCase(id) {
      return id === '22222222-2222-4222-8222-222222222222'
        ? { id, title: 'Case', steps: [{ id: 'history', title: 'History', choices: [] }] }
        : null;
    },
    async submitCase(userId, caseId, _responses) {
      return {
        attempt: { id: 'attempt-1', score: '100.00', userId, caseId },
        feedback: { history: { correct: true, explanation: 'Expert explanation', sources: [{ title: 'Source', url: 'https://example.org/source' }] } }
      };
    },
    async submitQuiz() { return null; },
    async attempts(userId) { return { attempts: [{ id: 'attempt-1', userId, score: '100.00' }] }; },
    async updateTrack(id, fields) { return { id, ...fields }; },
    async updateCase(id, fields) { return { id, ...fields }; },
    async updateQuestion(id, fields) { return { id, ...fields }; }
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/learning', createLearningRouter({
    authService: {
      async authenticate(token) {
        if (token === 'learner') return { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', role: 'student' };
        if (token === 'admin') return { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', role: 'admin' };
        return null;
      }
    },
    repository
  }));
  return app;
}

test('learning routes require authentication', async () => {
  const app = makeApp();
  const response = await request(app).get('/v1/learning/catalog');
  assert.equal(response.status, 401);
});

test('learners can fetch catalog, submit a scored attempt, and view attempt history', async () => {
  const app = makeApp();
  const cookie = `${SESSION_COOKIE_NAME}=learner`;
  const catalog = await request(app).get('/v1/learning/catalog').set('Cookie', cookie);
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.tracks[0].title, 'Nursing');

  const attempt = await request(app)
    .post('/v1/learning/cases/22222222-2222-4222-8222-222222222222/attempt')
    .set('Cookie', cookie)
    .send({ responses: { history: 'red_flags' } });
  assert.equal(attempt.status, 201);
  assert.equal(attempt.body.attempt.score, '100.00');
  assert.equal(attempt.body.feedback.history.correct, true);
  assert.ok(attempt.body.feedback.history.sources[0].url);

  const history = await request(app).get('/v1/learning/attempts').set('Cookie', cookie);
  assert.equal(history.status, 200);
  assert.equal(history.body.attempts.length, 1);
});

test('only admins can edit learning content', async () => {
  const app = makeApp();
  const learner = await request(app)
    .patch('/v1/learning/admin/cases/22222222-2222-4222-8222-222222222222')
    .set('Cookie', `${SESSION_COOKIE_NAME}=learner`)
    .send({ title: 'Changed' });
  assert.equal(learner.status, 403);

  const admin = await request(app)
    .patch('/v1/learning/admin/cases/22222222-2222-4222-8222-222222222222')
    .set('Cookie', `${SESSION_COOKIE_NAME}=admin`)
    .send({ title: 'Changed' });
  assert.equal(admin.status, 200);
  assert.equal(admin.body.content.title, 'Changed');
});

test('certificate config does not claim accreditation without an id', async () => {
  const previous = process.env.LEARNING_ACCREDITATION_ID;
  delete process.env.LEARNING_ACCREDITATION_ID;
  const app = makeApp();
  const response = await request(app).get('/v1/learning/certificate-config')
    .set('Cookie', `${SESSION_COOKIE_NAME}=learner`);
  assert.equal(response.status, 200);
  assert.equal(response.body.accredited, false);
  assert.equal(response.body.accreditationId, null);
  if (previous === undefined) delete process.env.LEARNING_ACCREDITATION_ID;
  else process.env.LEARNING_ACCREDITATION_ID = previous;
});
