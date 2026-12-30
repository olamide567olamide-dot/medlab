const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createPrivacyRouter } = require('../src/routes/privacy');
const { PgCaseRepository } = require('../src/services/cases/pgRepository');
const { decryptSecret, encryptSecret } = require('../src/services/auth/crypto');
const { PgDashboardRepository } = require('../src/services/dashboard/pgRepository');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');
const { shouldCacheRequest, offlineFallback } = require('../public/service-worker-cache-policy');
const { PgPrivacyRepository } = require('../src/services/privacy/pgRepository');

function appForPrivacy() {
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/privacy', createPrivacyRouter({
    authService: {
      async authenticate(token) {
        return token === 'account-a' ? { id: 'user-a', role: 'student' } : null;
      }
    },
    privacyRepository: {
      async preferences(userId) {
        calls.push(['preferences', userId]);
        return { analytics: false, functional: true };
      },
      async exportUserData(userId) {
        calls.push(['export', userId]);
        return { user: { id: userId }, cases: [] };
      },
      async requestDeletion(userId) {
        calls.push(['delete', userId]);
        return { requestedAt: '2026-01-01T00:00:00.000Z', scheduledFor: '2026-01-31T00:00:00.000Z' };
      },
      async cancelDeletion(userId) {
        calls.push(['cancel', userId]);
        return true;
      }
    }
  }));
  return { app, calls };
}

test('privacy preferences, exports, and deletion actions are scoped to the signed-in account', async () => {
  const { app, calls } = appForPrivacy();
  const cookie = `${SESSION_COOKIE_NAME}=account-a`;
  const preferences = await request(app).get('/api/privacy/preferences').set('Cookie', cookie);
  assert.equal(preferences.status, 200);
  assert.deepEqual(preferences.body.preferences, { analytics: false, functional: true });

  const exported = await request(app).get('/api/privacy/export').set('Cookie', cookie);
  assert.equal(exported.status, 200);
  assert.match(exported.headers['content-disposition'], /attachment/);
  assert.equal(exported.headers['cache-control'], 'no-store');
  assert.equal(exported.body.user.id, 'user-a');

  const invalidDeletion = await request(app).post('/api/privacy/deletion')
    .set('Cookie', cookie).send({ confirm: false });
  const scheduled = await request(app).post('/api/privacy/deletion')
    .set('Cookie', cookie).send({ confirm: true });
  const cancelled = await request(app).delete('/api/privacy/deletion').set('Cookie', cookie);
  const unauthorized = await request(app).get('/api/privacy/export');

  assert.equal(invalidDeletion.status, 400);
  assert.equal(scheduled.status, 202);
  assert.equal(cancelled.status, 200);
  assert.equal(unauthorized.status, 401);
  assert.deepEqual(calls.map((call) => call[1]), ['user-a', 'user-a', 'user-a', 'user-a']);
});

test('case repository encrypts private case payloads before database writes', async () => {
  const key = Buffer.alloc(32, 7);
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (/INSERT INTO cases/.test(sql)) {
        return {
          rows: [{
            id: 'case-id',
            status: 'draft',
            case_data: {},
            created_at: new Date('2026-01-01T00:00:00Z'),
            updated_at: new Date('2026-01-01T00:00:00Z')
          }]
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };
  const repository = new PgCaseRepository({ async connect() { return client; } }, key);
  const caseData = {
    title: 'Synthetic confidential presentation',
    discipline: 'nursing',
    context: { ageBand: '18_64_years', setting: 'outpatient' },
    presentingComplaint: { complaint: 'Synthetic private symptom details' }
  };

  const saved = await repository.create('user-a', caseData);
  const insert = statements.find((statement) => /INSERT INTO cases/.test(statement.sql));
  assert.equal(saved.title, caseData.title);
  assert.match(insert.sql, /case_data_ciphertext/);
  assert.equal(insert.values.includes(caseData.title), false);
  assert.deepEqual(JSON.parse(decryptSecret({
    ciphertext: insert.values[9],
    iv: insert.values[10],
    tag: insert.values[11]
  }, key)), caseData);
});

test('retention removes expired drafts, anonymizes AI text, and erases due accounts', async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (/DELETE FROM cases/.test(sql) && /updated_at < now/.test(sql)) {
        return { rowCount: 2, rows: [] };
      }
      if (/UPDATE ai_sessions/.test(sql) && /created_at < now/.test(sql)) {
        return { rowCount: 3, rows: [] };
      }
      if (/SELECT id FROM users/.test(sql)) {
        return { rowCount: 1, rows: [{ id: 'user-due' }] };
      }
      if (/DELETE FROM users/.test(sql)) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() {}
  };
  const repository = new PgPrivacyRepository({ async connect() { return client; } }, Buffer.alloc(32, 2));
  const result = await repository.applyRetention();

  assert.deepEqual(result, {
    draftsDeleted: 2,
    aiSessionsAnonymized: 3,
    accountsDeleted: 1
  });
  assert.ok(statements.some(({ sql }) => /sensitive_data_ciphertext = NULL/.test(sql)));
  assert.ok(statements.some(({ sql }) => /DELETE FROM feedback/.test(sql)));
  assert.ok(statements.some(({ sql }) => /DELETE FROM users/.test(sql)));
  assert.equal(statements[0].sql, 'BEGIN');
  assert.equal(statements[statements.length - 1].sql, 'COMMIT');
});

test('dashboard decrypts private case titles without exposing encrypted columns', async () => {
  const key = Buffer.alloc(32, 8);
  const encrypted = encryptSecret(JSON.stringify({ title: 'Private synthetic case' }), key);
  const pool = {
    async query(sql) {
      if (/FROM cases WHERE created_by/.test(sql)) {
        return { rows: [{ id: 'case-1', title: 'Private de-identified case',
          case_data_ciphertext: encrypted.ciphertext,
          case_data_iv: encrypted.iv,
          case_data_tag: encrypted.tag }], rowCount: 1 };
      }
      if (/FROM saved_items/.test(sql)) {
        return { rows: [{ id: 'case-2', title: 'Private de-identified case',
          case_data_ciphertext: encrypted.ciphertext,
          case_data_iv: encrypted.iv,
          case_data_tag: encrypted.tag }], rowCount: 1 };
      }
      if (/INSERT INTO audit_logs/.test(sql)) return { rows: [], rowCount: 1 };
      if (/FROM assessments/.test(sql)) return { rows: [], rowCount: 0 };
      if (/FROM notifications/.test(sql)) return { rows: [], rowCount: 0 };
      return { rows: [{
        id: 'user-a',
        name: 'Example User',
        email: 'user@example.test',
        discipline: 'nursing',
        level: 'student',
        country: 'GB',
        institution: 'Example Institution',
        language: 'en',
        units: 'metric'
      }], rowCount: 1 };
    }
  };
  const result = await new PgDashboardRepository(pool, key).overview('user-a');
  assert.equal(result.recentCases[0].title, 'Private synthetic case');
  assert.equal(result.savedCases[0].title, 'Private synthetic case');
  assert.equal('case_data_ciphertext' in result.recentCases[0], false);
});

test('offline cache policy never caches APIs or returns an app page for API failures', () => {
  const cachePaths = new Set(['/index.html', '/tools.html']);
  const origin = 'https://unifymedic.example';
  const get = { method: 'GET', mode: 'navigate' };
  assert.equal(shouldCacheRequest(get, new URL(`${origin}/index.html`), origin, cachePaths), true);
  assert.equal(shouldCacheRequest(get, new URL(`${origin}/index.html?token=private`), origin, cachePaths), false);
  assert.equal(shouldCacheRequest({ method: 'POST', mode: 'navigate' }, new URL(`${origin}/index.html`), origin, cachePaths), false);
  assert.equal(shouldCacheRequest(get, new URL(`${origin}/v1/cases`), origin, cachePaths), false);
  assert.equal(shouldCacheRequest(get, new URL(`${origin}/api/profile`), origin, cachePaths), false);
  assert.equal(shouldCacheRequest({ method: 'GET', destination: 'script' }, new URL(`${origin}/service-worker.js`), origin, cachePaths), false);
  assert.equal(shouldCacheRequest({ method: 'GET', destination: 'script' }, new URL(`${origin}/app.js`), origin, cachePaths), true);
  assert.equal(offlineFallback(get, new URL(`${origin}/v1/cases`), origin, cachePaths), null);
  assert.equal(offlineFallback(get, new URL(`${origin}/tools.html`), origin, cachePaths), '/tools.html');
});
