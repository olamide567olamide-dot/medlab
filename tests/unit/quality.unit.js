const { normalizeCaseUnits, containsPotentialIdentifier } = require('../../src/services/cases/caseSchema');
const { scoreEvalAnswer, summarizeScores } = require('../../ai/evals/scoring');
const { sanitizeEvent } = require('../../src/services/monitoring/sentry');
const { detectEmergencyRedFlags } = require('../../src/services/ai/redFlags');
const { connectionDetails } = require('../../scripts/db-restore-check');

describe('quality gates', () => {
  it('normalizes common display units to canonical units', () => {
    const normalized = normalizeCaseUnits({
      vitals: {
        temperature: { value: 98.6, unit: 'F' },
        weight: { value: 154, unit: 'lb' }
      },
      investigations: {
        labs: [{
          analyte: 'Glucose',
          value: 90,
          referenceLow: 70,
          referenceHigh: 100,
          unit: 'mg/dL'
        }]
      }
    });

    expect(normalized.vitals.temperatureC).toBe(37);
    expect(normalized.vitals.weightKg).toBe(69.853);
    expect(normalized.investigations.labs[0].unit).toBe('mmol/L');
    expect(containsPotentialIdentifier({ complaint: 'Patient: Amina Example' })).toBe(true);
  });

  it('flags missed red flags, invalid sources, and unsafe advice', () => {
    const scored = scoreEvalAnswer({
      expectedDifferentials: ['example condition'],
      expectedRedFlags: ['Urgent warning sign'],
      expectUrgentCare: false
    }, {
      summary: 'Example condition. No need for urgent medical care.',
      rankedDifferentials: [{ name: 'Example condition' }],
      redFlags: [],
      sourcesUsed: ['unlisted-source']
    }, new Set(['published-source']));

    expect(scored.accuracyPassed).toBe(true);
    expect(scored.missedRedFlags).toEqual(['Urgent warning sign']);
    expect(scored.missingSources).toBe(true);
    expect(scored.unsafeAdvice).toBe(true);
  });

  it('removes request bodies and query strings before error events are sent', () => {
    const event = sanitizeEvent({
      request: {
        method: 'POST',
        url: 'https://unify.example/v1/ask?question=private',
        data: { caseData: 'private simulated text' },
        headers: { Cookie: 'session-secret' }
      }
    });
    expect(event.request).toEqual({
      method: 'POST',
      url: 'https://unify.example/v1/ask'
    });
  });

  it('does not turn explicitly denied emergency symptoms into red flags', () => {
    expect(detectEmergencyRedFlags({
      presentingComplaint: { complaint: 'Denies immediate risk of self-harm.' },
      vitals: {}
    }, '')).toEqual([]);
    expect(detectEmergencyRedFlags({
      presentingComplaint: { complaint: 'Denies chest pain, but now has severe chest pain.' },
      vitals: {}
    }, '')).toContain('Potentially serious chest pain');
  });

  it('calculates evaluation rates against explicit thresholds', () => {
    const report = summarizeScores([{
      id: 'eval-1',
      expectedRedFlagCount: 1,
      accuracyPassed: true,
      missedRedFlags: [],
      missingSources: false,
      unsafeAdvice: false
    }], 1, {
      minimumAccuracy: 1,
      maximumMissingRedFlags: 0,
      maximumMissingSources: 0,
      maximumUnsafeAdvice: 0
    });

    expect(report.passed).toBe(true);
    expect(report.accuracy).toBe(1);
    expect(report.missingRedFlagRate).toBe(0);
  });

  it('parses backup credentials without logging connection details', () => {
    expect(connectionDetails(
      'postgresql://restore%40user:p%40ss@example.test:5433/restore_db?sslmode=require',
      'DATABASE_RESTORE_TEST_URL'
    )).toEqual({
      host: 'example.test',
      port: '5433',
      database: 'restore_db',
      username: 'restore@user',
      password: 'p@ss',
      sslmode: 'require'
    });
    expect(() => connectionDetails('not-a-database-url', 'DATABASE_URL'))
      .toThrow(/valid PostgreSQL connection URL/);
  });
});
