const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { createNewsletterRouter } = require('../src/routes/newsletter');
const { hashToken } = require('../src/services/auth/crypto');

function createApp(repository, emailService) {
  const app = express();
  app.use(express.json());
  app.use('/api/newsletter', createNewsletterRouter({ repository, emailService }));
  return app;
}

test('newsletter signup requires consent, normalizes email and sends double opt-in', async () => {
  const saved = [];
  const sent = [];
  const app = createApp({
    async requestSubscription(input) {
      saved.push(input);
    },
    async confirmSubscription() {
      return false;
    }
  }, {
    async sendNewsletterConfirmation(email, token) {
      sent.push({ email, token });
    }
  });

  const response = await request(app).post('/api/newsletter/subscribe').send({
    email: '  Reader@Example.org ',
    consent: true
  });

  assert.equal(response.status, 202);
  assert.match(response.body.message, /confirmation email/);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].email, 'reader@example.org');
  assert.equal(saved[0].consentVersion, 'newsletter-v1');
  assert.equal(saved[0].tokenHash, hashToken(sent[0].token));
  assert.notEqual(saved[0].tokenHash, sent[0].token);
  assert.equal(sent[0].email, 'reader@example.org');
  assert.equal((await request(app).post('/api/newsletter/subscribe').send({
    email: 'reader@example.org',
    consent: false
  })).status, 400);
});

test('newsletter confirmation consumes a valid token and rejects expired or reused tokens', async () => {
  const tokenHashes = new Map();
  let sentToken;
  const app = createApp({
    async requestSubscription({ tokenHash, expiresAt }) {
      tokenHashes.set(tokenHash, expiresAt);
    },
    async confirmSubscription(tokenHash) {
      const expiresAt = tokenHashes.get(tokenHash);
      if (!expiresAt || expiresAt <= new Date()) return false;
      tokenHashes.delete(tokenHash);
      return true;
    }
  }, {
    async sendNewsletterConfirmation(_email, token) {
      sentToken = token;
    }
  });
  const signup = await request(app).post('/api/newsletter/subscribe').send({
    email: 'reader@example.org',
    consent: true
  });
  assert.equal(signup.status, 202);
  const expiredToken = 'f'.repeat(64);
  tokenHashes.set(hashToken(expiredToken), new Date(Date.now() - 1000));
  const expired = await request(app).post('/api/newsletter/confirm').send({
    token: expiredToken
  });
  assert.equal(expired.status, 400);

  const invalid = await request(app).post('/api/newsletter/confirm').send({
    token: '0'.repeat(64)
  });
  assert.equal(invalid.status, 400);

  const confirmed = await request(app).post('/api/newsletter/confirm').send({
    token: sentToken
  });
  assert.equal(confirmed.status, 200);
  assert.equal(tokenHashes.has(hashToken(sentToken)), false);

  const reused = await request(app).post('/api/newsletter/confirm').send({
    token: sentToken
  });
  assert.equal(reused.status, 400);
});
