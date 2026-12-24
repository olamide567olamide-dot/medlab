const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createAskRouter } = require('../src/routes/ask');
const { errorHandler } = require('../src/middleware/errors');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');
const { createAIService } = require('../src/services/ai/aiService');
const {
  OpenAICompatibleProvider,
  MockAIProvider
} = require('../src/services/ai/providerAdapter');
const { PgKnowledgeRetriever } = require('../src/services/ai/retrievalService');
const { PgAIRepository } = require('../src/services/ai/pgRepository');
const { decryptSecret } = require('../src/services/auth/crypto');
const sampleQuestions = require('./fixtures/rag-sample-questions.json');

function caseInput(overrides = {}) {
  return {
    title: 'Simulated respiratory case',
    discipline: 'nursing',
    template: 'nursing',
    presentingComplaint: {
      complaint: 'Cough and fatigue',
      onset: 'Gradual',
      duration: '3 days',
      severity: 'moderate'
    },
    history: {
      currentSymptoms: 'Cough and fatigue',
      relevantNegatives: '',
      pastMedicalHistory: '',
      familyHistory: '',
      socialHistory: '',
      allergies: ''
    },
    vitals: {
      temperature: { value: 37, unit: 'C' },
      systolicBloodPressure: 120,
      diastolicBloodPressure: 80,
      pulseBpm: 75,
      respiratoryRate: 16,
      oxygenSaturation: 98,
      weight: { value: 70, unit: 'kg' }
    },
    examination: { summary: '', systems: '' },
    investigations: { labs: [], imaging: [] },
    medicines: [],
    context: {
      ageBand: '18_64_years',
      sex: 'not_specified',
      pregnancyStatus: 'not_specified',
      setting: 'outpatient',
      countryRegion: 'West Africa'
    },
    displayUnits: { temperature: 'C', weight: 'kg', glucose: 'mmol/L' },
    templateData: {},
    ...overrides
  };
}

const knowledge = [{
  id: 'respiratory:triage',
  title: 'Respiratory assessment guide',
  source: 'Example educational source',
  sourceUrl: 'https://example.org/respiratory',
  license: 'CC BY 4.0',
  version: '1.0',
  dateRetrieved: '2026-01-01',
  evidenceLevel: 'educational example',
  reviewer: 'Test reviewer',
  reviewedAt: '2026-01-02T00:00:00.000Z',
  category: 'guidelines',
  discipline: ['nursing'],
  countryRegion: [],
  status: 'published',
  text: 'Example source passage for respiratory assessment and monitoring.'
}];

function providerAnswer(sourcesUsed = ['respiratory:triage']) {
  return JSON.stringify({
    summary: 'A simulated educational summary.',
    rankedDifferentials: [{
      name: 'Example condition',
      reasoningFor: 'Some findings may be consistent.',
      reasoningAgainst: 'The case does not establish key features.'
    }],
    redFlags: [],
    suggestedNextInvestigations: ['Review relevant history and observations.'],
    disciplineSpecificActions: ['Assess, plan, implement, and evaluate nursing priorities.'],
    uncertaintyLevel: 'high',
    whatWouldChangeAssessment: ['Additional examination and source-supported results.'],
    sourcesUsed
  });
}

function makeService({ answer = providerAnswer(), passages = knowledge, generated = {} } = {}) {
  const calls = { provider: 0, retrieve: 0, saved: [] };
  const service = createAIService({
    provider: {
      async generate(input) {
        calls.provider += 1;
        calls.prompt = input.systemPrompt;
        calls.userPrompt = input.userPrompt;
        return { content: answer, modelName: 'test-model', modelVersion: 'test-model-2026-01', ...generated };
      }
    },
    retriever: {
      async search(query, filters) {
        calls.retrieve += 1;
        calls.query = { query, ...filters };
        return passages;
      }
    },
    repository: {
      async createSession(input) {
        calls.saved.push(input);
        return { id: 'session-1' };
      }
    },
    config: { aiModel: 'test-model' }
  });
  return { service, calls };
}

function makeApp(service) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/ask', createAskRouter({
    authService: {
      async authenticate(token) {
        return token === 'student-session' ? { id: 'user-1', role: 'student' } : null;
      }
    },
    aiService: service
  }));
  app.use(errorHandler);
  return app;
}

function authed(app) {
  return request(app).post('/v1/ask').set('Cookie', `${SESSION_COOKIE_NAME}=student-session`);
}

test('requires authentication and rejects likely identifiers before retrieval', async () => {
  const { service, calls } = makeService();
  const app = makeApp(service);
  const unauthorized = await request(app).post('/v1/ask').send({
    question: 'Review this case',
    caseData: caseInput()
  });
  const identifying = await authed(app).send({
    question: 'Please reason about Patient: Alex Example',
    caseData: caseInput()
  });

  assert.equal(unauthorized.status, 401);
  assert.equal(identifying.status, 422);
  assert.equal(identifying.body.code, 'POTENTIAL_IDENTIFIER');
  assert.equal(calls.retrieve, 0);
  assert.equal(calls.provider, 0);
});

test('returns urgent-care guidance before retrieval or model calls on red flags', async () => {
  const { service, calls } = makeService();
  const app = makeApp(service);
  const response = await authed(app).send({
    question: 'What should be considered?',
    caseData: caseInput({
      vitals: { ...caseInput().vitals, oxygenSaturation: 82 }
    })
  });

  assert.equal(response.status, 200);
  assert.match(response.body.summary, /urgent in-person care/i);
  assert.ok(response.body.redFlags.includes('Very low oxygen saturation'));
  assert.equal(calls.retrieve, 0);
  assert.equal(calls.provider, 0);
  assert.equal(calls.saved[0].modelVersion, 'red-flag-rules-v1');
});

test('retrieves sources, uses discipline prompts, validates output, and persists the answer', async () => {
  const { service, calls } = makeService();
  const app = makeApp(service);
  const response = await authed(app).send({
    question: 'How should this nursing assessment be prioritized?',
    locale: 'en',
    caseData: caseInput()
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.sessionId, 'session-1');
  assert.deepEqual(response.body.model, {
    name: 'test-model',
    version: 'test-model-2026-01'
  });
  assert.equal(response.body.sourcesUsed[0].id, 'respiratory:triage');
  assert.match(response.body.disclaimer, /not a diagnosis/i);
  assert.match(calls.prompt, /ADPIE framework/i);
  assert.equal(calls.saved[0].userId, 'user-1');
  assert.equal(calls.saved[0].modelName, 'test-model');
  assert.equal(calls.saved[0].modelVersion, 'test-model-2026-01');
  assert.equal(calls.saved[0].sourcesUsed[0].url, 'https://example.org/respiratory');
  assert.match(calls.query.query, /nursing assessment/);
  assert.equal(calls.query.discipline, 'nursing');
  assert.equal(calls.query.countryRegion, 'West Africa');
  assert.equal(calls.query.status, 'published');
  assert.equal(calls.query.locale, 'en');
  assert.equal(calls.query.limit, 5);
});

test('rejects empty retrieval results and ungrounded or malformed model output', async () => {
  const noSources = makeService({ passages: [] });
  const app = makeApp(noSources.service);
  const empty = await authed(app).send({
    question: 'Review this case',
    caseData: caseInput()
  });
  assert.equal(empty.status, 503);
  assert.equal(noSources.calls.provider, 0);

  const unknownSource = makeService({ answer: providerAnswer(['invented-source']) });
  const invalidSources = await authed(makeApp(unknownSource.service)).send({
    question: 'Review this case',
    caseData: caseInput()
  });
  assert.equal(invalidSources.status, 502);
  assert.equal(invalidSources.body.code, 'INVALID_AI_SOURCES');

  const noCitations = makeService({ answer: providerAnswer([]) });
  const missingSources = await authed(makeApp(noCitations.service)).send({
    question: 'Review this case',
    caseData: caseInput()
  });
  assert.equal(missingSources.status, 502);
  assert.equal(missingSources.body.code, 'INVALID_AI_ANSWER');

  const malformed = makeService({ answer: '{"summary":' });
  const invalidJson = await authed(makeApp(malformed.service)).send({
    question: 'Review this case',
    caseData: caseInput()
  });
  assert.equal(invalidJson.status, 502);
  assert.equal(invalidJson.body.code, 'INVALID_AI_JSON');
});

test('mock provider returns structured, source-linked output for tests', async () => {
  const provider = new MockAIProvider('mock-model');
  const generated = await provider.generate({
    userPrompt: JSON.stringify({ knowledgePassages: knowledge })
  });
  const answer = JSON.parse(generated.content);

  assert.equal(generated.modelVersion, 'mock-model');
  assert.deepEqual(answer.sourcesUsed, ['respiratory:triage']);
});

test('OpenAI-compatible provider retries transient failures and enforces JSON mode', async () => {
  let calls = 0;
  let requestOptions;
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://ai.example.org/v1',
    apiKey: 'test-only',
    timeoutMs: 1000,
    maxRetries: 1,
    fetchImpl: async (url, options) => {
      calls += 1;
      requestOptions = { url, options };
      if (calls === 1) return { ok: false, status: 503 };
      return {
        ok: true,
        async json() {
          return {
            model: 'remote-model-v2',
            choices: [{ message: { content: providerAnswer() } }]
          };
        }
      };
    }
  });
  const result = await provider.generate({
    model: 'remote-model',
    systemPrompt: 'system',
    userPrompt: '{}'
  });

  assert.equal(calls, 2);
  assert.equal(requestOptions.url, 'https://ai.example.org/v1/chat/completions');
  assert.equal(JSON.parse(requestOptions.options.body).response_format.type, 'json_object');
  assert.equal(requestOptions.options.headers.Authorization, 'Bearer test-only');
  assert.equal(result.modelVersion, 'remote-model-v2');
});

test('OpenAI-compatible provider times out and retries boundedly', async () => {
  let calls = 0;
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://ai.example.org/v1',
    apiKey: '',
    timeoutMs: 5,
    maxRetries: 1,
    fetchImpl: async (_url, { signal }) => {
      calls += 1;
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      });
    }
  });

  await assert.rejects(
    provider.generate({ model: 'remote-model', systemPrompt: 'system', userPrompt: '{}' }),
    /timed out/
  );
  assert.equal(calls, 2);
});

test('hybrid search returns cited results for ten sample questions and applies filters', async () => {
  const queries = [];
  let embeddingCalls = 0;
  let activeSample;
  const makeRow = (id, category) => ({
    id,
    record_id: `record-${id}`,
    passage_index: 0,
    passage_text: `Reviewed synthetic ${category} passage.`,
    category,
    title: `Synthetic ${category} entry`,
    disciplines: [],
    country_regions: [],
    locale: 'en',
    source: 'Synthetic test source',
    source_url: 'https://example.org/source',
    license: 'CC BY 4.0',
    version: 'test-1',
    date_retrieved: '2026-01-01',
    evidence_level: 'synthetic',
    reviewer: 'Test reviewer',
    reviewed_at: '2026-01-02T00:00:00.000Z',
    status: 'published'
  });
  const retriever = new PgKnowledgeRetriever({
    async query(sql, values) {
      queries.push({ sql, values });
      const category = activeSample.category;
      const expected = makeRow(`expected-${category}`, category);
      const distractorCategory = category === 'conditions' ? 'symptoms' : 'conditions';
      const distractor = makeRow(`distractor-${distractorCategory}`, distractorCategory);
      if (sql.includes('websearch_to_tsquery')) return { rows: [expected] };
      return { rows: [distractor, expected] };
    }
  }, {
    model: 'test-embedding-model',
    async embed() {
      embeddingCalls += 1;
      return [0.2, 0.3, 0.4];
    }
  });

  for (const sample of sampleQuestions) {
    activeSample = sample;
    queries.length = 0;
    const results = await retriever.search(sample.question, {
      discipline: sample.discipline,
      countryRegion: sample.countryRegion === 'Global' ? null : sample.countryRegion,
      status: 'published',
      locale: 'en',
      limit: 5
    });

    assert.equal(results[0].category, sample.category, sample.question);
    assert.equal(results[0].sourceUrl, 'https://example.org/source');
    assert.equal(results[0].license, 'CC BY 4.0');
    assert.match(queries[0].sql, /r\.status = 'published'/);
    assert.match(queries[0].sql, /btrim\(r\.source\) <> ''/);
    assert.match(queries[1].sql, /btrim\(r\.license\) <> ''/);
    assert.match(queries[0].sql, /websearch_to_tsquery/);
    assert.match(queries[1].sql, /embedding <=> \$1::vector/);
    assert.match(queries[0].sql, /lower\(region\) = lower\(\$3\)/);
    assert.equal(queries[0].values[1], sample.discipline);
    assert.equal(
      queries[0].values[2],
      sample.countryRegion === 'Global' ? null : sample.countryRegion
    );
    assert.equal(queries[1].values[5], 'test-embedding-model');
  }
  assert.equal(embeddingCalls, 10);
});

test('AI session repository parameterizes structured answers, model version, and sources', async () => {
  let query;
  const encryptionKey = Buffer.alloc(32, 3);
  const repository = new PgAIRepository({
    async query(sql, values) {
      query = { sql, values };
      return { rows: [{ id: 'ai-session-1', created_at: new Date('2026-01-01T00:00:00Z') }] };
    }
  }, encryptionKey);
  const answer = { summary: 'Educational summary.', sourcesUsed: knowledge };
  const saved = await repository.createSession({
    userId: 'user-1',
    question: 'What should be considered?',
    answer,
    modelName: 'hosted-model',
    modelVersion: 'hosted-model-v2',
    sourcesUsed: knowledge,
    latencyMs: 123
  });

  assert.equal(saved.id, 'ai-session-1');
  assert.match(query.sql, /INSERT INTO ai_sessions/);
  assert.equal(query.values[0], 'user-1');
  assert.equal(query.values[2], 'hosted-model');
  assert.equal(query.values[3], 'hosted-model-v2');
  assert.equal(query.values[4], JSON.stringify(knowledge));
  assert.equal(query.values.includes('What should be considered?'), false);
  assert.deepEqual(JSON.parse(decryptSecret({
    ciphertext: query.values[6],
    iv: query.values[7],
    tag: query.values[8]
  }, encryptionKey)), {
    question: 'What should be considered?',
    structuredAnswer: answer
  });
});
