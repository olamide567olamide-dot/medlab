const { z } = require('zod');

const disciplines = [
  'medicine and surgery',
  'nursing',
  'medical laboratory science',
  'public health',
  'pharmacy',
  'other'
];
const templates = ['medical', 'nursing', 'laboratory', 'public_health'];
const text = (max = 2000) => z.string().trim().max(max).optional().default('');
const nullableNumber = z.number().finite().nullable().default(null);
const potentialIdentifierPatterns = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?\d[\d\s().-]{6,}\d)\b/,
  /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/,
  /\b(?:patient|client|subject)\s*(?:name\s*)?[:=-]?\s*[\p{Lu}][\p{Ll}'-]+\s+[\p{Lu}][\p{Ll}'-]+\b/iu,
  /\b(?:name|address|phone|mobile|mrn|medical record|record number|national id|passport)\s*[:#=-]\s*\S+/i,
  /\b\d{1,6}\s+(?:[\p{L}\d.'-]+\s+){0,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|apartment|apt)\b/iu
];

const caseInputSchema = z.object({
  title: z.string().trim().max(160).optional().default('Untitled simulated case')
    .transform((value) => value || 'Untitled simulated case'),
  discipline: z.enum(disciplines).default('other'),
  template: z.enum(templates).default('medical'),
  presentingComplaint: z.object({
    complaint: text(1200),
    onset: text(160),
    duration: text(160),
    severity: z.enum(['not_specified', 'mild', 'moderate', 'severe']).default('not_specified')
  }).strict(),
  history: z.object({
    currentSymptoms: text(2000),
    relevantNegatives: text(2000),
    pastMedicalHistory: text(2000),
    familyHistory: text(1200),
    socialHistory: text(2000),
    allergies: text(1000)
  }).strict(),
  vitals: z.object({
    temperature: z.object({
      value: nullableNumber,
      unit: z.enum(['C', 'F']).default('C')
    }).strict(),
    systolicBloodPressure: nullableNumber,
    diastolicBloodPressure: nullableNumber,
    pulseBpm: nullableNumber,
    respiratoryRate: nullableNumber,
    oxygenSaturation: nullableNumber,
    weight: z.object({
      value: nullableNumber,
      unit: z.enum(['kg', 'lb']).default('kg')
    }).strict()
  }).strict(),
  examination: z.object({
    summary: text(3000),
    systems: text(3000)
  }).strict(),
  investigations: z.object({
    labs: z.array(z.object({
      analyte: z.string().trim().min(1).max(100),
      value: nullableNumber,
      referenceLow: nullableNumber,
      referenceHigh: nullableNumber,
      unit: z.string().trim().min(1).max(40),
      interpretation: text(1200)
    }).strict()).max(30).default([]),
    imaging: z.array(z.object({
      modality: z.string().trim().min(1).max(100),
      bodyRegion: text(120),
      findings: text(2000)
    }).strict()).max(20).default([])
  }).strict(),
  medicines: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    dose: text(100),
    route: text(80),
    frequency: text(120)
  }).strict()).max(30).default([]),
  context: z.object({
    ageBand: z.enum([
      'not_specified',
      '0_28_days',
      '1_12_months',
      '1_4_years',
      '5_12_years',
      '13_17_years',
      '18_64_years',
      '65_plus'
    ]).default('not_specified'),
    sex: z.enum(['not_specified', 'female', 'male', 'intersex', 'other']).default('not_specified'),
    pregnancyStatus: z.enum(['not_specified', 'not_applicable', 'pregnant', 'not_pregnant', 'unknown'])
      .default('not_specified'),
    setting: z.enum([
      'not_specified',
      'community',
      'primary_care',
      'outpatient',
      'hospital',
      'emergency_department',
      'laboratory',
      'public_health',
      'other'
    ]).default('not_specified'),
    countryRegion: text(100)
  }).strict(),
  displayUnits: z.object({
    temperature: z.enum(['C', 'F']).default('C'),
    weight: z.enum(['kg', 'lb']).default('kg'),
    glucose: z.enum(['mmol/L', 'mg/dL']).default('mmol/L')
  }).strict().default({ temperature: 'C', weight: 'kg', glucose: 'mmol/L' }),
  templateData: z.record(z.string().max(80), z.string().trim().max(2000)).default({})
}).strict().superRefine((data, context) => {
  const { vitals } = data;
  const temp = vitals.temperature.value;
  if (temp !== null && (temp < (vitals.temperature.unit === 'F' ? -58 : -50)
    || temp > (vitals.temperature.unit === 'F' ? 140 : 60))) {
    context.addIssue({ code: 'custom', path: ['vitals', 'temperature', 'value'], message: 'Temperature is outside the supported range.' });
  }
  const weight = vitals.weight.value;
  if (weight !== null && (weight < (vitals.weight.unit === 'lb' ? 0.22 : 0.1)
    || weight > (vitals.weight.unit === 'lb' ? 2204.62 : 1000))) {
    context.addIssue({ code: 'custom', path: ['vitals', 'weight', 'value'], message: 'Weight is outside the supported range.' });
  }
  const ranges = [
    ['systolicBloodPressure', 40, 300],
    ['diastolicBloodPressure', 20, 200],
    ['pulseBpm', 0, 300],
    ['respiratoryRate', 0, 100],
    ['oxygenSaturation', 0, 100]
  ];
  ranges.forEach(([key, minimum, maximum]) => {
    const value = vitals[key];
    if (value !== null && (value < minimum || value > maximum)) {
      context.addIssue({ code: 'custom', path: ['vitals', key], message: `${key} is outside the supported range.` });
    }
  });
  data.investigations.labs.forEach((lab, index) => {
    const isGlucose = /glucose/i.test(lab.analyte);
    const unit = lab.unit.toLowerCase();
    const limit = isGlucose
      ? (unit === 'mg/dl' ? 2000 : unit === 'mmol/l' ? 110 : 10000000)
      : 10000000;
    [lab.value, lab.referenceLow, lab.referenceHigh].forEach((value, fieldIndex) => {
      if (value !== null && (value < 0 || value > limit)) {
        context.addIssue({
          code: 'custom',
          path: ['investigations', 'labs', index, ['value', 'referenceLow', 'referenceHigh'][fieldIndex]],
          message: 'Laboratory values must be non-negative and within the supported range.'
        });
      }
    });
  });
});

function containsPotentialIdentifier(value) {
  const pending = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === 'string'
      && potentialIdentifierPatterns.some((pattern) => pattern.test(current))) {
      return true;
    }
    if (Array.isArray(current)) {
      pending.push(...current);
    } else if (current && typeof current === 'object') {
      pending.push(...Object.values(current));
    }
  }
  return false;
}

function round(value, precision) {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function normalizeCaseUnits(caseData) {
  const normalized = JSON.parse(JSON.stringify(caseData));
  const temperature = normalized.vitals.temperature;
  normalized.vitals.temperatureC = temperature.value === null
    ? null
    : round(temperature.unit === 'F' ? (temperature.value - 32) * 5 / 9 : temperature.value, 2);
  const weight = normalized.vitals.weight;
  normalized.vitals.weightKg = weight.value === null
    ? null
    : round(weight.unit === 'lb' ? weight.value * 0.45359237 : weight.value, 3);
  delete normalized.vitals.temperature;
  delete normalized.vitals.weight;

  normalized.investigations.labs = normalized.investigations.labs.map((lab) => {
    if (!/glucose/i.test(lab.analyte) || lab.unit.toLowerCase() !== 'mg/dl') return lab;
    return {
      ...lab,
      value: lab.value === null ? null : round(lab.value / 18.0182, 3),
      referenceLow: lab.referenceLow === null ? null : round(lab.referenceLow / 18.0182, 3),
      referenceHigh: lab.referenceHigh === null ? null : round(lab.referenceHigh / 18.0182, 3),
      unit: 'mmol/L'
    };
  });
  return normalized;
}

module.exports = {
  caseInputSchema,
  containsPotentialIdentifier,
  normalizeCaseUnits
};
