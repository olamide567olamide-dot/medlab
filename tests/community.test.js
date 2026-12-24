const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createCommunityRouter } = require('../src/routes/community');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function makeApp() {
  const repository = {
    async listSpaces() { return { spaces: [] }; },
    async listPosts() { return { posts: [] }; },
    async createPost(spaceId, userId, data) { return { id: 'post-1', spaceId, userId, ...data }; },
    async listComments() { return { comments: [] }; },
    async createComment(postId, userId, data) { return { id: 'comment-1', postId, userId, ...data }; },
    async notifyReplyAndMentions() {},
    async reactPost(postId, userId, reaction) { return { postId, userId, reaction }; },
    async followSpace(spaceId, userId) { return { spaceId, userId }; },
    async followPost(postId, userId) { return { postId, userId }; },
    async createContribution() { return null; },
    async createReport() { return { id: 'report-1' }; },
    async moderate(moderatorId, data) { return { id: 'action-1', moderatorId, ...data }; },
    async reviewAppeal(id, reviewerId, status) { return { id, reviewerId, status }; },
    async createAppeal(userId, data) { return { id: 'appeal-1', userId, ...data }; }
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/community', createCommunityRouter({
    authService: {
      async authenticate(token) {
        if (token === 'student') return { id: '11111111-1111-4111-8111-111111111111', role: 'student' };
        if (token === 'moderator') return { id: '22222222-2222-4222-8222-222222222222', role: 'moderator' };
        if (token === 'admin') return { id: '33333333-3333-4333-8333-333333333333', role: 'admin' };
        return null;
      }
    },
    repository,
    emailService: null
  }));
  return app;
}

test('community routes require authentication', async () => {
  const app = makeApp();
  const response = await request(app).get('/v1/community/spaces');
  assert.equal(response.status, 401);
});

test('identifier-like posts are blocked', async () => {
  const app = makeApp();
  const response = await request(app)
    .post('/v1/community/spaces/44444444-4444-4444-8444-444444444444/posts')
    .set('Cookie', `${SESSION_COOKIE_NAME}=student`)
    .send({ title: 'De-identified?', body: 'Patient name: Alex Example' });
  assert.equal(response.status, 422);
  assert.equal(response.body.code, 'POTENTIAL_IDENTIFIER');
});

test('students cannot create moderation actions', async () => {
  const app = makeApp();
  const response = await request(app)
    .post('/v1/community/moderation/actions')
    .set('Cookie', `${SESSION_COOKIE_NAME}=student`)
    .send({
      userId: '55555555-5555-4555-8555-555555555555',
      action: 'hide',
      reason: 'Violates community conduct',
      postId: '66666666-6666-4666-8666-666666666666'
    });
  assert.equal(response.status, 403);
});

test('moderators can hide, warn or ban content and admins can review appeals', async () => {
  const app = makeApp();
  const action = await request(app)
    .post('/v1/community/moderation/actions')
    .set('Cookie', `${SESSION_COOKIE_NAME}=moderator`)
    .send({
      userId: '55555555-5555-4555-8555-555555555555',
      action: 'warn',
      reason: 'Repeated conduct violation',
      postId: '66666666-6666-4666-8666-666666666666'
    });
  assert.equal(action.status, 201);

  const appeal = await request(app)
    .post('/v1/community/moderation/appeals/77777777-7777-4777-8777-777777777777/review')
    .set('Cookie', `${SESSION_COOKIE_NAME}=admin`)
    .send({ status: 'approved' });
  assert.equal(appeal.status, 200);
});
