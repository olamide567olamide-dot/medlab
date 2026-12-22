const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createCasesRouter } = require('../src/routes/cases');
const { SESSION_COOKIE_NAME } = require('../src/middleware/auth');

function caseInput(overrides = {}) {
  return {
    title: 'Simulated respiratory case',
    discipline: 'medicine and surgery',
    template: 'medical',
    presentingComplaint: {
      complaint: 'Shortness of breath and cough',
      onset: 'Gradual',
      duration: '3 days',
      severity: 'moderate'
    },
    history: {
      currentSymptoms: 'Cough, fatigue',
      relevantNegatives: '',
      pastMedicalHistory: '',
      familyHistory: '',
      socialHistory: '',
      allergies: ''
    },
    vitals: {
      temperature: { value: 98.6, unit: 'F' },
      systolicBloodPressure: 120,
      diastolicBloodPressure: 80,
      pulseBpm: 75,
      respiratoryRate: 16,
      oxygenSaturation: 98,
      weight: { value: 154, unit: 'lb' }
    },
    examination: { summary: 'No distress', systems: '' },
    investigations: {
      labs: [{
        analyte: 'Glucose',
        value: 90,
        referenceLow: 70,
        referenceHigh: 100,
        unit: 'mg/dL',
        interpretation: 'Within reference range'
      }],
      imaging: []
    },
    medicines: [],
    context: {
      ageBand: '18_64_years',
      sex: 'not_specified',
      pregnancyStatus: 'not_specified',
      setting: 'outpatient',
      countryRegion: 'West Africa'
    },
    displayUnits: { temperature: 'F', weight: 'lb', glucose: 'mg/dL' },
    templateData: {},
    ...overrides
  };
}

function createMemoryRepository() {
  const cases = new Map();
  return {
    async listForUser(userId) {
      return [...cases.values()].filter((item) => item.userId === userId).map((item) => item.caseData);
    },
    async create(userId, data) {
      const savedCase = { ...data, id: randomUUID(), version: 1, status: 'draft' };
      cases.set(savedCase.id, { userId, caseData: savedCase });
      return savedCase;
    },
    async findForUser(caseId, userId) {
      const item = cases.get(caseId);
      return item && item.userId === userId ? item.caseData : null;
    },
    async update(caseId, userId, data) {
      const item = cases.get(caseId);
      if (!item || item.userId !== userId) return null;
      item.caseData = { ...data, id: caseId, version: item.caseData.version + 1, status: 'draft' };
      return item.caseData;
    },
    async duplicate(caseId, userId) {
      const item = cases.get(caseId);
      if (!item || item.userId !== userId) return null;
      return this.create(userId, {
        ...item.caseData,
        title: `Copy of ${item.caseData.title}`.slice(0, 160)
      });
    }
  };
}

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/v1/cases', createCasesRouter({
    authService: {
      async authenticate(token) {
        if (token === 'owner-session') return { id: 'owner-1' };
        if (token === 'other-session') return { id: 'other-user' };
        return null;
      }
    },
    caseRepository: createMemoryRepository()
  }));
  return app;
}

function withSession(app, token = 'owner-session') {
  const cookie = `${SESSION_COOKIE_NAME}=${token}`;
  return {
    get(path) { return request(app).get(path).set('Cookie', cookie); },
    post(path) { return request(app).post(path).set('Cookie', cookie); },
    put(path) { return request(app).put(path).set('Cookie', cookie); }
  };
}

test('requires authentication and blocks identifying data and invalid ranges', async () => {
  const app = createTestApp();
  const unauthorized = await request(app).post('/v1/cases').send(caseInput());
  const identifying = await withSession(app).post('/v1/cases').send(caseInput({
    presentingComplaint: { complaint: 'Patient: Alex Example', onset: '', duration: '', severity: 'not_specified' }
  }));
  const invalidRange = await withSession(app).post('/v1/cases').send(caseInput({
    vitals: {
      ...caseInput().vitals,
      oxygenSaturation: 150
    }
  }));

  assert.equal(unauthorized.status, 401);
  assert.equal(identifying.status, 422);
  assert.equal(identifying.body.code, 'POTENTIAL_IDENTIFIER');
  assert.equal(invalidRange.status, 400);
});

test('creates, lists, edits, and duplicates cases with canonical units and owner checks', async () => {
  const app = createTestApp();
  const owner = withSession(app);
  const created = await owner.post('/v1/cases').send(caseInput());

  assert.equal(created.status, 201);
  assert.equal(created.body.case.vitals.temperatureC, 37);
  assert.equal(created.body.case.vitals.weightKg, 69.853);
  assert.equal(created.body.case.investigations.labs[0].unit, 'mmol/L');
  assert.equal(created.body.case.investigations.labs[0].value, 4.995);

  const listed = await owner.get('/v1/cases');
  const ownerView = await owner.get(`/v1/cases/${created.body.case.id}`);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.cases.length, 1);
  assert.equal(ownerView.status, 200);
  const caseId = created.body.case.id;
  const edited = await owner.put(`/v1/cases/${caseId}`).send(caseInput({
    title: 'Updated simulated case'
  }));
  const duplicate = await owner.post(`/v1/cases/${caseId}/duplicate`);
  const otherUserView = await withSession(app, 'other-session').get(`/v1/cases/${caseId}`);

  assert.equal(edited.status, 200);
  assert.equal(edited.body.case.version, 2);
  assert.equal(edited.body.case.title, 'Updated simulated case');
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.body.case.title, 'Copy of Updated simulated case');
  assert.equal(duplicate.body.case.version, 1);
  assert.equal(otherUserView.status, 404);
});
