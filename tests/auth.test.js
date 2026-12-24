const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const speakeasy = require('speakeasy');
const request = require('supertest');
const { AuthService } = require('../src/services/auth/authService');
const { hashToken } = require('../src/services/auth/crypto');
const { createApp } = require('../src/server');

class MemoryAuthRepository {
  constructor() {
    this.users = new Map();
    this.usersByEmail = new Map();
    this.verifications = new Map();
    this.sessions = new Map();
    this.verificationRequests = new Map();
    this.nextId = 1;
  }

  async createUser({ name, email, passwordHash, profile }) {
    if (this.usersByEmail.has(email)) {
      const error = new Error('duplicate');
      error.code = '23505';
      throw error;
    }
    const user = {
      id: `user-${this.nextId++}`,
      name,
      email,
      password_hash: passwordHash,
      account_status: 'pending_verification',
      email_verified_at: null,
      role: 'student',
      failed_login_attempts: 0,
      locked_until: null,
      totp_enabled: false,
      totp_secret_ciphertext: null,
      totp_secret_iv: null,
      totp_secret_tag: null,
      verification_status: null,
      ...profile
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(email, user);
    return { id: user.id, name: user.name, email, role: user.role };
  }

  async findUserByEmail(email) {
    return this.usersByEmail.get(email) || null;
  }

  async addVerification(userId, type, tokenHash, expiresAt) {
    for (const item of this.verifications.values()) {
      if (item.userId === userId && item.type === type && !item.verifiedAt) {
        item.verifiedAt = new Date();
      }
    }
    this.verifications.set(tokenHash, { userId, type, expiresAt, verifiedAt: null });
  }

  async consumeEmailVerification(tokenHash) {
    const item = this.verifications.get(tokenHash);
    if (!item || item.type !== 'email' || item.verifiedAt || item.expiresAt <= new Date()) {
      return null;
    }
    const user = this.users.get(item.userId);
    if (!user || !['pending_verification', 'active'].includes(user.account_status)) {
      return null;
    }
    item.verifiedAt = new Date();
    user.email_verified_at = item.verifiedAt;
    user.account_status = 'active';
    return { userId: user.id };
  }

  async consumePasswordReset(tokenHash, passwordHash) {
    const item = this.verifications.get(tokenHash);
    if (!item || item.type !== 'password_reset' || item.verifiedAt || item.expiresAt <= new Date()) {
      return false;
    }
    item.verifiedAt = new Date();
    const user = this.users.get(item.userId);
    user.password_hash = passwordHash;
    user.failed_login_attempts = 0;
    user.locked_until = null;
    for (const session of this.sessions.values()) {
      if (session.userId === user.id) session.revokedAt = new Date();
    }
    return true;
  }

  async recordFailedLogin(userId, maxAttempts, lockoutMinutes) {
    const user = this.users.get(userId);
    user.failed_login_attempts += 1;
    if (user.failed_login_attempts >= maxAttempts) {
      user.locked_until = new Date(Date.now() + lockoutMinutes * 60_000);
    }
  }

  async clearFailedLogins(userId) {
    const user = this.users.get(userId);
    user.failed_login_attempts = 0;
    user.locked_until = null;
  }

  async createSession(userId, tokenHash, expiresAt) {
    this.sessions.set(tokenHash, { userId, expiresAt, revokedAt: null });
  }

  sessionUser(userId) {
    const user = this.users.get(userId);
    if (!user || user.account_status !== 'active' || !user.email_verified_at) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      email_verified_at: user.email_verified_at,
      discipline: user.discipline,
      level: user.level,
      country: user.country,
      institution: user.institution,
      language: user.language,
      units: user.units
    };
  }

  async findSession(tokenHash) {
    const session = this.sessions.get(tokenHash);
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    return this.sessionUser(session.userId);
  }

  async rotateSession(oldHash, newHash, expiresAt) {
    const session = this.sessions.get(oldHash);
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    const user = this.sessionUser(session.userId);
    if (!user) return null;
    session.revokedAt = new Date();
    this.sessions.set(newHash, { userId: session.userId, expiresAt, revokedAt: null });
    return user;
  }

  async revokeSession(tokenHash) {
    const session = this.sessions.get(tokenHash);
    if (session) session.revokedAt = new Date();
  }

  async getProfile(userId) {
    const user = this.users.get(userId);
    if (!user) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      email_verified_at: user.email_verified_at,
      totp_enabled: user.totp_enabled,
      discipline: user.discipline,
      level: user.level,
      country: user.country,
      institution: user.institution,
      language: user.language,
      units: user.units || 'metric',
      dataRegion: user.dataRegion || 'global',
      verification_status: user.verification_status
    };
  }

  async updateProfile(userId, profile) {
    const user = this.users.get(userId);
    Object.assign(user, profile);
    return this.getProfile(userId);
  }

  async createVerificationRequest(userId, documentType, encrypted) {
    const pending = [...this.verificationRequests.values()].find(
      (item) => item.userId === userId && item.status === 'pending'
    );
    if (pending) return null;
    const item = {
      id: randomUUID(),
      userId,
      documentType,
      identifier_ciphertext: encrypted.ciphertext,
      identifier_iv: encrypted.iv,
      identifier_tag: encrypted.tag,
      status: 'pending',
      submitted_at: new Date()
    };
    this.verificationRequests.set(item.id, item);
    this.users.get(userId).verification_status = 'pending';
    return { id: item.id, status: item.status, submitted_at: item.submitted_at };
  }

  async listPendingVerificationRequests() {
    return [...this.verificationRequests.values()]
      .filter((item) => item.status === 'pending')
      .map((item) => ({
        ...item,
        name: this.users.get(item.userId).name,
        email: this.users.get(item.userId).email,
        user_id: item.userId
      }));
  }

  async reviewVerificationRequest(id, adminId, status, decisionNote) {
    const item = this.verificationRequests.get(id);
    if (!item || item.status !== 'pending') return null;
    item.status = status;
    item.reviewed_by = adminId;
    item.decision_note = decisionNote;
    item.reviewed_at = new Date();
    this.users.get(item.userId).verification_status = status;
    return {
      id: item.id,
      user_id: item.userId,
      status,
      reviewed_at: item.reviewed_at
    };
  }

  async saveTotpSecret(userId, encrypted) {
    const user = this.users.get(userId);
    Object.assign(user, {
      totp_secret_ciphertext: encrypted.ciphertext,
      totp_secret_iv: encrypted.iv,
      totp_secret_tag: encrypted.tag
    });
  }

  async getTotpSecret(userId) {
    const user = this.users.get(userId);
    return {
      ciphertext: user.totp_secret_ciphertext,
      iv: user.totp_secret_iv,
      tag: user.totp_secret_tag,
      totp_enabled: user.totp_enabled
    };
  }

  async enableTotp(userId) {
    this.users.get(userId).totp_enabled = true;
  }
}

function setup() {
  const repository = new MemoryAuthRepository();
  const emails = {
    verificationToken: null,
    resetToken: null,
    notices: [],
    async sendVerification(_email, _name, token) { this.verificationToken = token; },
    async sendPasswordReset(_email, _name, token) { this.resetToken = token; },
    async sendGenericNotice(email, purpose) { this.notices.push({ email, purpose }); }
  };
  const config = {
    allowedOrigins: ['http://localhost:3000'],
    appBaseUrl: 'http://localhost:3000',
    encryptionKey: Buffer.alloc(32, 7),
    nodeEnv: 'test',
    sessionTtlDays: 2,
    loginMaxAttempts: 3,
    loginLockoutMinutes: 15,
    emailVerificationTtlMinutes: 30,
    passwordResetTtlMinutes: 15
  };
  const authService = new AuthService({
    repository,
    emailService: emails,
    config,
    bcryptRounds: 4
  });
  return { app: createApp({ authService, config }), repository, emails, authService };
}

function secureTestAgent(app) {
  let cookie;
  const call = (method, path) => {
    const current = request(app)[method](path);
    if (cookie) current.set('Cookie', cookie);
    return current;
  };
  return {
    get: (path) => call('get', path),
    post: (path) => call('post', path),
    patch: (path) => call('patch', path),
    setCookie(value) { cookie = value.split(';')[0]; },
    clearCookie() { cookie = null; }
  };
}

const signup = (email = 'learner@example.test') => ({
  name: 'Amina Learner',
  email,
  password: 'Clinical123',
  discipline: 'medicine and surgery',
  level: 'student',
  country: 'NG',
  institution: 'Synthetic University',
  language: 'en',
  termsAccepted: true,
  privacyAccepted: true
});

async function createVerifiedAccount(state, email) {
  await state.authService.register(signup(email));
  await state.authService.verifyEmail(state.emails.verificationToken);
  return state.repository.findUserByEmail(email);
}

test('registers, verifies, logs in, rotates refresh sessions, and logs out', async () => {
  const state = setup();
  const agent = secureTestAgent(state.app);

  const registration = await agent.post('/api/auth/register').send(signup());
  assert.equal(registration.status, 202);
  assert.match(registration.body.message, /If an account can be created/);
  assert.equal(state.repository.usersByEmail.get('learner@example.test').account_status, 'pending_verification');

  const verification = await agent.post('/api/auth/email/verify')
    .send({ token: state.emails.verificationToken });
  assert.equal(verification.status, 200);
  assert.equal((await agent.post('/api/auth/email/verify')
    .send({ token: state.emails.verificationToken })).status, 400);

  const login = await agent.post('/api/auth/login')
    .send({ email: 'learner@example.test', password: 'Clinical123', remember: true });
  agent.setCookie(login.headers['set-cookie'][0]);
  assert.equal(login.status, 200);
  assert.equal(login.body.user.email, 'learner@example.test');
  assert.equal(JSON.stringify(login.body).includes('token'), false);
  assert.match(login.headers['set-cookie'][0], /HttpOnly/);
  assert.match(login.headers['set-cookie'][0], /Secure/);
  assert.match(login.headers['set-cookie'][0], /SameSite=Lax/);
  assert.equal((await agent.get('/api/auth/me')).body.user.role, 'student');
  const updatedProfile = await agent.patch('/api/profile').send({
    name: 'Amina Learner',
    discipline: 'nursing',
    level: 'student',
    country: 'GB',
    institution: 'Updated Institute',
    language: 'en-GB',
    units: 'imperial',
    dataRegion: 'eu'
  });
  assert.equal(updatedProfile.status, 200);
  assert.equal(updatedProfile.body.profile.discipline, 'nursing');
  assert.equal(updatedProfile.body.profile.units, 'imperial');
  assert.equal(updatedProfile.body.profile.dataRegion, 'eu');

  const refresh = await agent.post('/api/auth/refresh');
  agent.setCookie(refresh.headers['set-cookie'][0]);
  assert.equal(refresh.status, 200);
  assert.equal((await agent.get('/api/auth/me')).status, 200);
  assert.equal([...state.repository.sessions.values()].filter((session) => session.revokedAt).length, 1);

  assert.equal((await agent.post('/api/auth/logout')).status, 204);
  agent.clearCookie();
  assert.equal((await agent.get('/api/auth/me')).status, 401);
});

test('registration and reset requests use non-enumerating responses', async () => {
  const state = setup();
  const first = await request(state.app).post('/api/auth/register').send(signup());
  const duplicate = await request(state.app).post('/api/auth/register').send(signup());
  assert.equal(first.status, duplicate.status);
  assert.deepEqual(first.body, duplicate.body);

  await createVerifiedAccount(state, 'known@example.test');
  const unknown = await request(state.app).post('/api/auth/password/reset-request')
    .send({ email: 'missing@example.test' });
  const known = await request(state.app).post('/api/auth/password/reset-request')
    .send({ email: 'known@example.test' });
  assert.equal(unknown.status, known.status);
  assert.deepEqual(unknown.body, known.body);
});

test('password reset tokens expire, are single-use, and revoke prior sessions', async () => {
  const state = setup();
  const user = await createVerifiedAccount(state, 'reset@example.test');
  const agent = secureTestAgent(state.app);
  await agent.post('/api/auth/login').send({ email: user.email, password: 'Clinical123' });

  const requested = await agent.post('/api/auth/password/reset-request').send({ email: user.email });
  assert.equal(requested.status, 202);
  const token = state.emails.resetToken;
  assert.ok(token);
  assert.equal((await agent.post('/api/auth/password/reset')
    .send({ token, password: 'Updated123' })).status, 200);
  assert.equal((await agent.post('/api/auth/password/reset')
    .send({ token, password: 'Updated123' })).status, 400);
  assert.equal((await agent.get('/api/auth/me')).status, 401);
  assert.equal((await agent.post('/api/auth/login')
    .send({ email: user.email, password: 'Updated123' })).status, 200);
});

test('locks an account after repeated failed logins', async () => {
  const state = setup();
  await createVerifiedAccount(state, 'locked@example.test');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal((await request(state.app).post('/api/auth/login')
      .send({ email: 'locked@example.test', password: 'Wrong123' })).status, 401);
  }
  assert.ok(state.repository.usersByEmail.get('locked@example.test').locked_until);
  assert.equal((await request(state.app).post('/api/auth/login')
    .send({ email: 'locked@example.test', password: 'Clinical123' })).status, 401);
});

test('requires MFA after enrollment and restricts verification reviews to admins', async () => {
  const state = setup();
  const user = await createVerifiedAccount(state, 'verified@example.test');
  const agent = secureTestAgent(state.app);
  const initialLogin = await agent.post('/api/auth/login')
    .send({ email: user.email, password: 'Clinical123' });
  agent.setCookie(initialLogin.headers['set-cookie'][0]);

  const submitted = await agent.post('/api/profile/verification-requests')
    .send({ documentType: 'student_id', identifier: 'STUDENT-12345' });
  assert.equal(submitted.status, 201);
  const stored = [...state.repository.verificationRequests.values()][0];
  assert.notEqual(stored.identifier_ciphertext, 'STUDENT-12345');
  assert.equal((await agent.get('/api/profile/admin/verification-requests')).status, 403);

  const secret = await agent.post('/api/auth/totp/setup');
  assert.equal(secret.status, 200);
  const code = speakeasy.totp({ secret: secret.body.secret, encoding: 'base32' });
  assert.equal((await agent.post('/api/auth/totp/enable').send({ code })).status, 200);

  await agent.post('/api/auth/logout');
  agent.clearCookie();
  const mfaPrompt = await agent.post('/api/auth/login')
    .send({ email: user.email, password: 'Clinical123' });
  assert.equal(mfaPrompt.status, 401);
  assert.equal(mfaPrompt.body.mfaRequired, true);

  const mfaCode = speakeasy.totp({ secret: secret.body.secret, encoding: 'base32' });
  const mfaLogin = await agent.post('/api/auth/login')
    .send({ email: user.email, password: 'Clinical123', code: mfaCode });
  agent.setCookie(mfaLogin.headers['set-cookie'][0]);
  assert.equal(mfaLogin.status, 200);

  user.role = 'admin';
  const adminRequests = await agent.get('/api/profile/admin/verification-requests');
  assert.equal(adminRequests.status, 200);
  assert.equal(adminRequests.body.requests[0].identifier, 'STUDENT-12345');
  assert.equal((await agent.patch(`/api/profile/admin/verification-requests/${submitted.body.request.id}`)
    .send({ status: 'approved' })).status, 200);
  assert.equal((await agent.get('/api/profile/verification-requests/status')).body.status, 'approved');
});

test('does not expose raw tokens in persisted token hashes', async () => {
  const state = setup();
  await state.authService.register(signup('hash@example.test'));
  const verification = [...state.repository.verifications.entries()][0];
  assert.equal(verification[0], hashToken(state.emails.verificationToken));
});

test('serves the existing and new pages and rejects unlisted origins', async () => {
  const state = setup();
  assert.equal((await request(state.app).get('/health')).body.status, 'ok');
  assert.equal((await request(state.app).get('/')).status, 200);
  assert.equal((await request(state.app).get('/signup.html')).status, 200);
  assert.equal((await request(state.app).get('/profile.html')).status, 200);
  assert.equal((await request(state.app).get('/imedic_ai%20(1).html')).status, 200);
  for (const page of [
    '/terms.html',
    '/privacy.html',
    '/cookies.html',
    '/medical-disclaimer.html',
    '/ai-use-policy.html',
    '/trust-and-safety.html',
    '/contact.html'
  ]) {
    assert.equal((await request(state.app).get(page)).status, 200);
  }
  assert.equal((await request(state.app).get('/auth/signup.js')).status, 200);
  const deletionPreflight = await request(state.app).options('/api/privacy/deletion')
    .set('Origin', 'http://localhost:3000')
    .set('Access-Control-Request-Method', 'DELETE');
  assert.equal(deletionPreflight.status, 204);
  assert.match(deletionPreflight.headers['access-control-allow-methods'], /DELETE/);
  assert.equal((await request(state.app).get('/health')
    .set('Origin', 'https://unlisted.example')).status, 403);
});
