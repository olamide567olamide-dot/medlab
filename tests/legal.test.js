const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createConsentRouter } = require('../src/routes/consent');
const { createContactRouter } = require('../src/routes/contact');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function createTestApp(path, router) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(path, router);
  return app;
}

test('stores anonymous and authenticated consent against the correct subject', async () => {
  const saved = [];
  const app = createTestApp('/api/consent', createConsentRouter({
    authService: {
      async authenticate(token) {
        return token === 'valid-session' ? { id: 'user-1' } : null;
      }
    },
    consentRepository: {
      async savePreferences(subject, preferences) {
        saved.push({ subject, preferences });
      }
    }
  }));
  const anonymousId = 'c0d0a8a4-482a-47b6-9a7d-2553744d9d67';

  const anonymousResponse = await request(app).post('/api/consent').send({
    anonymousId,
    analytics: false,
    functional: true
  });
  const authenticatedResponse = await request(app)
    .post('/api/consent')
    .set('Cookie', `${SESSION_COOKIE_NAME}=valid-session`)
    .send({ analytics: true, functional: false });

  assert.equal(anonymousResponse.status, 200);
  assert.equal(authenticatedResponse.status, 200);
  assert.deepEqual(saved, [
    {
      subject: { userId: null, anonymousId },
      preferences: { analytics: false, functional: true }
    },
    {
      subject: { userId: 'user-1', anonymousId: null },
      preferences: { analytics: true, functional: false }
    }
  ]);
});

test('rejects invalid consent and requires a consent subject', async () => {
  const app = createTestApp('/api/consent', createConsentRouter({
    authService: { async authenticate() { return null; } },
    consentRepository: { async savePreferences() { assert.fail('must not save invalid consent'); } }
  }));

  const invalidResponse = await request(app).post('/api/consent').send({
    anonymousId: 'not-a-uuid',
    analytics: false,
    functional: false
  });
  const missingSubjectResponse = await request(app).post('/api/consent').send({
    analytics: false,
    functional: false
  });

  assert.equal(invalidResponse.status, 400);
  assert.equal(missingSubjectResponse.status, 400);
});

test('validates contact messages and sends only sanitized submissions', async () => {
  const submissions = [];
  const app = createTestApp('/api/contact', createContactRouter({
    contactService: {
      async sendContactMessage(submission) {
        submissions.push(submission);
      }
    }
  }));
  const validSubmission = {
    name: 'Alex Example',
    email: 'alex@example.org',
    category: 'general',
    message: `${'A'.repeat(19)}\u0000B`,
    noPatientData: true
  };

  const validResponse = await request(app).post('/api/contact').send(validSubmission);
  const invalidResponse = await request(app).post('/api/contact').send({
    ...validSubmission,
    noPatientData: false
  });

  assert.equal(validResponse.status, 202);
  assert.equal(invalidResponse.status, 400);
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].message, `${'A'.repeat(19)}B`);
});
