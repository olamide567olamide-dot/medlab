(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.UnifyTools = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const source = (name, url, version) => ({ name, url, version });
  const metadata = {
    bmi: source('CDC Adult BMI assessment', 'https://www.cdc.gov/bmi/adult-calculator/index.html', 'CDC calculator page'),
    bsa: source('Mosteller formula', 'https://doi.org/10.1056/NEJM198403223108116', 'Mosteller 1987'),
    gcs: source('Teasdale and Jennett GCS', 'https://doi.org/10.1016/S0140-6736(74)91639-0', '1974'),
    qsofa: source('Sepsis-3 qSOFA', 'https://doi.org/10.1001/jama.2016.0288', '2016'),
    curb65: source('CURB-65 pneumonia severity', 'https://doi.org/10.1136/thorax.58.5.377', '2003'),
    wells: source('Wells DVT criteria', 'https://doi.org/10.1016/S0140-6736(03)12865-5', '2003'),
    chadsvasc: source('CHA2DS2-VASc', 'https://doi.org/10.1378/chest.09-1584', '2010'),
    egfr: source('CKD-EPI creatinine equation', 'https://doi.org/10.7326/M21-3457', '2021 race-free equation'),
    anionGap: source('Harrison’s Principles of Internal Medicine: acid-base disorders', 'https://doi.org/10.1056/NEJMra1001032', 'General clinical reference'),
    correctedCalcium: source('Corrected calcium convention', 'https://doi.org/10.1053/j.ajkd.2011.03.012', 'Common 0.8 mg/dL convention'),
    dosing: source('Institutional weight-based dosing requires current protocol', 'https://www.fda.gov/drugs/drug-safety-and-availability', 'Verify local protocol'),
    fluids: source('Institutional maintenance-fluid protocols', 'https://www.nice.org.uk/guidance/ng29', 'Verify local protocol'),
    labRanges: source('Institution-specific laboratory ranges', 'https://www.who.int/publications', 'Use local validated ranges')
  };

  function finiteNumber(value, name, minimum = 0) {
    const number = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(number) || number < minimum) {
      throw new RangeError(`${name} must be a number >= ${minimum}.`);
    }
    return number;
  }

  function bmi(weightKg, heightCm) {
    weightKg = finiteNumber(weightKg, 'Weight kg');
    heightCm = finiteNumber(heightCm, 'Height cm');
    const heightM = heightCm / 100;
    if (!heightM) throw new RangeError('Height cm must be greater than 0.');
    const value = weightKg / (heightM * heightM);
    const interpretation = value < 18.5 ? 'Underweight range' : value < 25 ? 'Healthy range' : value < 30 ? 'Overweight range' : 'Obesity range';
    return { value, unit: 'kg/m²', steps: [`Height = ${heightCm} cm = ${heightM} m`, `BMI = ${weightKg} kg ÷ (${heightM} m)²`], interpretation, warnings: ['Adult classification thresholds may not apply to children, pregnancy, or athletes.'], source: metadata.bmi };
  }

  function bsa(weightKg, heightCm) {
    weightKg = finiteNumber(weightKg, 'Weight kg');
    heightCm = finiteNumber(heightCm, 'Height cm');
    const value = Math.sqrt((heightCm * weightKg) / 3600);
    return { value, unit: 'm²', steps: [`Mosteller: sqrt((${heightCm} cm × ${weightKg} kg) ÷ 3600)`], interpretation: 'Body surface area estimate', warnings: ['Confirm formula and unit conventions for the intended clinical protocol.'], source: metadata.bsa };
  }

  function gcs({ eye, verbal, motor }) {
    eye = finiteNumber(eye, 'Eye', 1);
    verbal = finiteNumber(verbal, 'Verbal', 1);
    motor = finiteNumber(motor, 'Motor', 1);
    if (eye > 4 || verbal > 5 || motor > 6) {
      throw new RangeError('GCS eye, verbal and motor components exceed standard maxima.');
    }
    const value = Number(eye) + Number(verbal) + Number(motor);
    return { value, unit: 'points', steps: [`Eye ${eye} + Verbal ${verbal} + Motor ${motor}`], interpretation: value <= 8 ? 'Severe injury range' : value <= 12 ? 'Moderate injury range' : 'Mild injury range', warnings: ['GCS may be limited by intubation, sedation, language or paralysis; document limitations.'], source: metadata.gcs };
  }

  function qsofa({ respiratoryRate, systolicBp, alteredMentation }) {
    const rr = finiteNumber(respiratoryRate, 'Respiratory rate');
    const sbp = finiteNumber(systolicBp, 'Systolic BP');
    const value = (rr >= 22 ? 1 : 0) + (sbp <= 100 ? 1 : 0) + (alteredMentation ? 1 : 0);
    return { value, unit: 'points', steps: [`RR ≥22/min: ${rr >= 22 ? 1 : 0}`, `SBP ≤100 mmHg: ${sbp <= 100 ? 1 : 0}`, `Altered mentation: ${alteredMentation ? 1 : 0}`], interpretation: value >= 2 ? 'Higher-risk qSOFA' : 'Lower qSOFA point count', warnings: ['qSOFA is not a sepsis rule-out or diagnostic test.'], source: metadata.qsofa };
  }

  function curb65({ confusion, bunMgDl, respiratoryRate, systolicBp, diastolicBp, age }) {
    const rr = finiteNumber(respiratoryRate, 'Respiratory rate');
    const sbp = finiteNumber(systolicBp, 'Systolic BP');
    const dbp = finiteNumber(diastolicBp, 'Diastolic BP');
    const years = finiteNumber(age, 'Age');
    finiteNumber(bunMgDl, 'BUN mg/dL');
    const value = (confusion ? 1 : 0) + (Number(bunMgDl) > 19 ? 1 : 0) +
      (rr >= 30 ? 1 : 0) + (sbp < 90 || dbp <= 60 ? 1 : 0) + (years >= 65 ? 1 : 0);
    return { value, unit: 'points', steps: ['Confusion +1', 'BUN >19 mg/dL +1', 'RR ≥30/min +1', 'SBP <90 or DBP ≤60 mmHg +1', 'Age ≥65 years +1'], interpretation: value >= 3 ? 'High severity category; urgent clinician review' : value === 2 ? 'Moderate severity category' : 'Lower point count', warnings: ['Use with clinical judgement and local pneumonia guidance; 30-day mortality estimates vary.'], source: metadata.curb65 };
  }

  function wellsDvt({ activeCancer, paralysisOrParesis, bedriddenOrSurgery, tenderness, entireLegSwollen, calfSwelling, pittingEdema, collateralVeins, previousDvt, alternativeDiagnosisLikely }) {
    const value = (activeCancer ? 1 : 0) + (paralysisOrParesis ? 1 : 0) +
      (bedriddenOrSurgery ? 1 : 0) + (tenderness ? 1 : 0) + (entireLegSwollen ? 1 : 0) +
      (calfSwelling ? 1 : 0) + (pittingEdema ? 1 : 0) + (collateralVeins ? 1 : 0) +
      (previousDvt ? 1 : 0) - (alternativeDiagnosisLikely ? 2 : 0);
    const interpretation = value <= 0 ? 'Low pretest probability under common stratification' : value <= 2 ? 'Moderate pretest probability' : 'High pretest probability';
    return { value, unit: 'points', steps: ['Add listed DVT criteria; subtract 2 points for an equally/ more likely alternative diagnosis.'], interpretation, warnings: ['Local pathways and D-dimer age adjustment may apply.'], source: metadata.wells };
  }

  function chadsvasc({ congestiveHeartFailure, hypertension, age, diabetes, strokeTiaTe, vascularDisease, sex }) {
    const years = finiteNumber(age, 'Age');
    const value = (congestiveHeartFailure ? 1 : 0) + (hypertension ? 1 : 0) +
      (years >= 75 ? 2 : years >= 65 ? 1 : 0) + (diabetes ? 1 : 0) +
      (strokeTiaTe ? 2 : 0) + (vascularDisease ? 1 : 0) + (String(sex).toLowerCase() === 'female' ? 1 : 0);
    return { value, unit: 'points', steps: ['CHF 1; hypertension 1; age 65–74 1 or ≥75 2; diabetes 1; stroke/TIA/systemic embolism 2; vascular disease 1; female sex 1.'], interpretation: value === 0 ? '0 points (male/female sex context applies)' : `${value} points`, warnings: ['Antithrombotic decisions require full AF and bleeding-risk assessment and guideline context.'], source: metadata.chadsvasc };
  }

  function egfrCkdEpi({ creatinineMgDl, age, sex }) {
    const creatinine = finiteNumber(creatinineMgDl, 'Creatinine mg/dL');
    const years = finiteNumber(age, 'Age');
    const female = String(sex).toLowerCase() === 'female';
    const k = female ? 0.7 : 0.9;
    const a = female ? -0.241 : -0.302;
    const sexMultiplier = female ? 1.012 : 1;
    const value = 142 * Math.pow(Math.min(creatinine / k, 1), a) *
      Math.pow(Math.max(creatinine / k, 1), -1.200) * Math.pow(years, -0.302) * sexMultiplier;
    return { value, unit: 'mL/min/1.73 m²', steps: [`2021 CKD-EPI creatinine calculation for ${female ? 'female' : 'male'} sex; age ${years} years; creatinine ${creatinine} mg/dL`], interpretation: value >= 90 ? 'eGFR ≥90 mL/min/1.73 m²' : value >= 60 ? 'eGFR 60–89 mL/min/1.73 m²' : 'Reduced eGFR category; confirm persistence and context', warnings: ['Race-free 2021 creatinine equation; not for acute kidney injury alone or all populations; confirm laboratory and clinical context.'], source: metadata.egfr };
  }

  function anionGap(sodium, chloride, bicarbonate) {
    sodium = finiteNumber(sodium, 'Sodium');
    chloride = finiteNumber(chloride, 'Chloride');
    bicarbonate = finiteNumber(bicarbonate, 'Bicarbonate');
    const value = sodium - (chloride + bicarbonate);
    return { value, unit: 'mEq/L', steps: [`${sodium} - (${chloride} + ${bicarbonate})`], interpretation: 'Compare with laboratory-specific reference interval', warnings: ['Reference ranges vary with method and albumin; this is not a diagnosis.'], source: metadata.anionGap };
  }

  function correctedCalcium(calciumMgDl, albuminGdl) {
    calciumMgDl = finiteNumber(calciumMgDl, 'Calcium mg/dL');
    albuminGdl = finiteNumber(albuminGdl, 'Albumin g/dL');
    const value = calciumMgDl + 0.8 * (4 - albuminGdl);
    return { value, unit: 'mg/dL', steps: [`${calciumMgDl} + 0.8 × (4.0 - ${albuminGdl})`], interpretation: 'Adjusted calcium estimate', warnings: ['Interpret with ionized calcium and clinical context; correction conventions vary.'], source: metadata.correctedCalcium };
  }

  function weightDose(weightKg, dosePerKg, frequencyPerDay = 1) {
    weightKg = finiteNumber(weightKg, 'Weight kg');
    dosePerKg = finiteNumber(dosePerKg, 'Dose mg/kg');
    frequencyPerDay = finiteNumber(frequencyPerDay, 'Frequency per day', 1);
    const perDose = weightKg * dosePerKg;
    const daily = perDose * frequencyPerDay;
    return { value: perDose, unit: 'mg/dose', steps: [`${weightKg} kg × ${dosePerKg} mg/kg`, `Daily estimate ${daily} mg/day`], interpretation: 'Calculated dose estimate', warnings: ['Verify drug, indication, renal/hepatic function, route, concentration and local protocol; this does not replace pharmacist review.'], source: metadata.dosing };
  }

  function fluidRate(weightKg, rateMlKgHour, hours = 1) {
    weightKg = finiteNumber(weightKg, 'Weight kg');
    rateMlKgHour = finiteNumber(rateMlKgHour, 'Fluid mL/kg/hour');
    hours = finiteNumber(hours, 'Hours', 1);
    const hourly = weightKg * rateMlKgHour;
    const total = hourly * hours;
    return { value: hourly, unit: 'mL/hour', steps: [`${weightKg} kg × ${rateMlKgHour} mL/kg/hour`, `Total over ${hours} h = ${total} mL`], interpretation: 'Calculated fluid estimate', warnings: ['Verify indication, fluid type, cardiac/renal status and local protocol.'], source: metadata.fluids };
  }

  function convert(value, from, to) {
    value = finiteNumber(value, 'Value');
    const converters = {
      'mg/dL-to-mmol/L': (n) => n / 18,
      'mmol/L-to-mg/dL': (n) => n * 18,
      'kg-to-lb': (n) => n * 2.2046226218,
      'lb-to-kg': (n) => n / 2.2046226218,
      'C-to-F': (n) => n * 9 / 5 + 32,
      'F-to-C': (n) => (n - 32) * 5 / 9
    };
    const key = `${from}-to-${to}`;
    if (from === to) return { value, unit: to, steps: [`Identity conversion: ${value} ${from}`], interpretation: 'No conversion required', warnings: [] };
    if (!converters[key]) throw new RangeError('Unsupported unit conversion.');
    const converted = converters[key](value);
    return { value: converted, unit: to, steps: [`${value} ${from} converted to ${to}`], interpretation: 'Converted value', warnings: ['Confirm analyte-specific conversion factors; glucose convention used for mg/dL and mmol/L.'] };
  }

  function labReferenceLookup({ analyte, ageGroup, sex }) {
    const ranges = {
      haemoglobin: {
        adult: { female: [12, 15.5, 'g/dL'], male: [13.5, 17.5, 'g/dL'] },
        child: { female: [11.5, 14.5, 'g/dL'], male: [11.5, 14.5, 'g/dL'] }
      },
      glucose: { adult: { female: [70, 99, 'mg/dL'], male: [70, 99, 'mg/dL'] }, child: { female: [70, 99, 'mg/dL'], male: [70, 99, 'mg/dL'] } }
    };
    const key = String(analyte).toLowerCase();
    const age = ['child', 'adult'].includes(String(ageGroup).toLowerCase()) ? String(ageGroup).toLowerCase() : null;
    const selectedSex = ['female', 'male'].includes(String(sex).toLowerCase()) ? String(sex).toLowerCase() : null;
    if (!ranges[key] || !age || !selectedSex) throw new RangeError('Choose a supported analyte, age group and sex.');
    const [low, high, unit] = ranges[key][age][selectedSex];
    return { value: `${low}–${high}`, unit, steps: [`Local lookup placeholder for ${key}; ${age}; ${selectedSex}`], interpretation: 'Illustrative range — verify against the performing laboratory', warnings: ['Ranges are method-, population-, pregnancy- and institution-specific. This lookup is not sufficient for clinical decisions.'], source: metadata.labRanges };
  }

  return { metadata, bmi, bsa, gcs, qsofa, curb65, wellsDvt, chadsvasc, egfrCkdEpi, anionGap, correctedCalcium, weightDose, fluidRate, convert, labReferenceLookup };
});
