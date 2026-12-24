const { randomBytes, randomUUID } = require('node:crypto');
const express = require('express');
const { createApp } = require('../../src/server');
const { createAIService } = require('../../src/services/ai/aiService');

const usersByEmail = new Map();
const usersById = new Map();
const verificationTokens = new Map();
const sessions = new Map();
const caseRows = new Map();
const source = {
  id: 'e2e:synthetic-reference',
  title: 'Synthetic e2e reference',
  source: 'Playwright-only synthetic reference',
  sourceUrl: 'https://example.org/synthetic-e2e-reference',
  license: 'Synthetic test material',
  version: 'e2e-1',
  dateRetrieved: '2026-01-01',
  evidenceLevel: 'test fixture',
  reviewer: 'Test fixture',
  reviewedAt: '2026-01-01T00:00:00.000Z',
  category: 'guidelines',
  discipline: ['medicine and surgery'],
  countryRegion: [],
  status: 'published',
  text: 'This is synthetic test content, not clinical guidance.'
};

const authService = {
  async register(input) {
    if (usersByEmail.has(input.email)) return;
    const user = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      password: input.password,
      role: 'student',
      verified: false,
      discipline: input.discipline,
      level: input.level,
      country: input.country,
      institution: input.institution,
      language: input.language
    };
    usersByEmail.set(user.email, user);
    usersById.set(user.id, user);
    verificationTokens.set(randomBytes(32).toString('hex'), user.id);
  },
  async verifyEmail(token) {
    const userId = verificationTokens.get(token);
    const user = usersById.get(userId);
    if (!user) {
      const error = new Error('This verification link is invalid or has expired.');
      error.status = 400;
      throw error;
    }
    user.verified = true;
    verificationTokens.delete(token);
  },
  async login({ email, password }) {
    const user = usersByEmail.get(email);
    if (!user || !user.verified || user.password !== password) {
      const error = new Error('Unable to log in. Check your credentials and verification status.');
      error.status = 401;
      throw error;
    }
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    sessions.set(token, user.id);
    return { token, expiresAt, user: publicUser(user) };
  },
  async authenticate(token) {
    const user = usersById.get(sessions.get(token));
    return user?.verified ? publicUser(user) : null;
  },
  async getProfile(userId) {
    const user = usersById.get(userId);
    return user ? { country: user.country, language: user.language } : {};
  },
  async logout(token) {
    sessions.delete(token);
  },
  async refresh(token) {
    const user = usersById.get(sessions.get(token));
    if (!user) {
      const error = new Error('A valid session is required.');
      error.status = 401;
      throw error;
    }
    sessions.delete(token);
    const nextToken = randomBytes(32).toString('hex');
    sessions.set(nextToken, user.id);
    return { token: nextToken, expiresAt: new Date(Date.now() + 60 * 60 * 1000), user: publicUser(user) };
  }
};

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    country: user.country,
    language: user.language
  };
}

const caseRepository = {
  async listForUser(userId) {
    return [...caseRows.values()]
      .filter((row) => row.userId === userId)
      .map((row) => row.caseData);
  },
  async create(userId, data) {
    const savedCase = { ...data, id: randomUUID(), version: 1, status: 'draft' };
    caseRows.set(savedCase.id, { userId, caseData: savedCase });
    return savedCase;
  },
  async findForUser(caseId, userId) {
    const row = caseRows.get(caseId);
    return row?.userId === userId ? row.caseData : null;
  },
  async update(caseId, userId, data) {
    const row = caseRows.get(caseId);
    if (!row || row.userId !== userId) return null;
    row.caseData = { ...data, id: caseId, version: row.caseData.version + 1, status: 'draft' };
    return row.caseData;
  },
  async duplicate(caseId, userId) {
    const row = caseRows.get(caseId);
    if (!row || row.userId !== userId) return null;
    return this.create(userId, { ...row.caseData, title: `Copy of ${row.caseData.title}` });
  }
};

const aiService = createAIService({
  provider: {
    async generate({ userPrompt }) {
      const prompt = JSON.parse(userPrompt);
      return {
        content: JSON.stringify({
          summary: 'Synthetic e2e educational reasoning; verify findings with professional judgment.',
          rankedDifferentials: [{
            name: 'Example condition',
            reasoningFor: 'Some simulated findings may be consistent.',
            reasoningAgainst: 'The vignette does not establish a diagnosis.'
          }],
          redFlags: [],
          suggestedNextInvestigations: ['Review relevant history and observations.'],
          disciplineSpecificActions: ['Use local professional guidance.'],
          uncertaintyLevel: 'high',
          whatWouldChangeAssessment: ['Additional history and examination findings.'],
          sourcesUsed: [prompt.knowledgePassages[0].id]
        }),
        modelName: 'playwright-fixture',
        modelVersion: 'playwright-fixture-v1'
      };
    }
  },
  retriever: { async search() { return [source]; } },
  repository: { async createSession() { return { id: randomUUID() }; } },
  config: { aiModel: 'playwright-fixture' }
});

const config = {
  allowedOrigins: ['http://127.0.0.1:3011'],
  appBaseUrl: 'http://127.0.0.1:3011',
  encryptionKey: Buffer.alloc(32, 11),
  nodeEnv: 'test',
  sessionTtlDays: 1,
  loginMaxAttempts: 5,
  loginLockoutMinutes: 15,
  emailVerificationTtlMinutes: 30,
  passwordResetTtlMinutes: 15
};

const root = express();
root.get('/__test__/verification', (req, res) => {
  const user = usersByEmail.get(String(req.query.email || '').toLowerCase());
  if (!user) return res.status(404).json({ error: 'Test account not found.' });
  const entry = [...verificationTokens.entries()].find(([, userId]) => userId === user.id);
  if (!entry) return res.status(404).json({ error: 'Verification message not found.' });
  return res.json({ token: entry[0] });
});
root.use(createApp({
  authService,
  config,
  caseRepository,
  aiService,
  consentRepository: { async savePreferences() {} }
}));

if (require.main === module) {
  const port = Number(process.env.E2E_PORT || 3011);
  root.listen(port, '127.0.0.1', () => {
    console.log(`Playwright fixture server listening on 127.0.0.1:${port}.`);
  });
}

module.exports = { app: root };
