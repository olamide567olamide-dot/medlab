const test = require('node:test');
const assert = require('node:assert/strict');
const tools = require('../public/tools/calculators');
const formulaModules = [
  require('../src/tools/formulas/bmi'),
  require('../src/tools/formulas/bsa'),
  require('../src/tools/formulas/gcs'),
  require('../src/tools/formulas/qsofa'),
  require('../src/tools/formulas/curb65'),
  require('../src/tools/formulas/wells'),
  require('../src/tools/formulas/chadsvasc'),
  require('../src/tools/formulas/egfr'),
  require('../src/tools/formulas/anion-gap'),
  require('../src/tools/formulas/corrected-calcium'),
  require('../src/tools/formulas/weight-dose'),
  require('../src/tools/formulas/fluid'),
  require('../src/tools/formulas/convert'),
  require('../src/tools/formulas/lab-reference')
];

test('formula modules are individually loadable', () => {
  assert.equal(formulaModules.length, 14);
  formulaModules.forEach((formula) => assert.equal(typeof formula, 'function'));
});

test('BMI and BSA return unit-bearing results', () => {
  assert.equal(tools.bmi(70, 175).unit, 'kg/m²');
  assert.ok(tools.bmi(70, 175).value > 22);
  assert.equal(tools.bsa(70, 175).unit, 'm²');
  assert.ok(tools.bsa(70, 175).value > 1.7);
});

test('GCS and qSOFA score supported ranges', () => {
  assert.deepEqual(tools.gcs({ eye: 4, verbal: 5, motor: 6 }), {
    value: 15,
    unit: 'points',
    steps: ['Eye 4 + Verbal 5 + Motor 6'],
    interpretation: 'Mild injury range',
    warnings: ['GCS may be limited by intubation, sedation, language or paralysis; document limitations.'],
    source: tools.metadata.gcs
  });
  assert.equal(tools.qsofa({ respiratoryRate: 22, systolicBp: 90, alteredMentation: true }).value, 3);
  assert.throws(() => tools.gcs({ eye: 5, verbal: 5, motor: 6 }), /standard maxima/);
});

test('CURB-65, Wells and CHA2DS2-VASc calculate with warnings', () => {
  assert.equal(tools.curb65({ confusion: true, bunMgDl: 20, respiratoryRate: 31, systolicBp: 85, diastolicBp: 60, age: 70 }).value, 5);
  assert.equal(tools.wellsDvt({ previousDvt: true, alternativeDiagnosisLikely: false }).value, 1);
  assert.equal(tools.chadsvasc({ hypertension: true, age: 75, sex: 'male' }).value, 3);
  assert.ok(tools.wellsDvt({}).warnings.length);
});

test('CKD-EPI eGFR, anion gap and corrected calcium return units', () => {
  assert.equal(tools.egfrCkdEpi({ creatinineMgDl: 1, age: 40, sex: 'male' }).unit, 'mL/min/1.73 m²');
  assert.equal(tools.anionGap(140, 104, 24).value, 12);
  assert.equal(tools.anionGap(140, 104, 24).unit, 'mEq/L');
  assert.equal(tools.correctedCalcium(8.5, 3).unit, 'mg/dL');
});

test('dosing, fluids and unit conversions include units and daily/total steps', () => {
  const dose = tools.weightDose(50, 10, 2);
  assert.equal(dose.unit, 'mg/dose');
  assert.match(dose.steps[1], /1000 mg\/day/);
  const fluid = tools.fluidRate(50, 2, 24);
  assert.equal(fluid.unit, 'mL/hour');
  assert.match(fluid.steps[1], /2400 mL/);
  assert.equal(tools.convert(180, 'mg/dL', 'mmol/L').unit, 'mmol/L');
  assert.equal(tools.convert(10, 'kg', 'lb').unit, 'lb');
  assert.ok(tools.convert(37, 'C', 'F').value > 98);
});

test('lab lookup validates selections and supplies explicit units', () => {
  const result = tools.labReferenceLookup({ analyte: 'haemoglobin', ageGroup: 'adult', sex: 'female' });
  assert.equal(result.unit, 'g/dL');
  assert.throws(() => tools.labReferenceLookup({ analyte: 'unknown', ageGroup: 'adult', sex: 'female' }), /supported analyte/);
});
