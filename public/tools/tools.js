(function () {
  'use strict';
  const tools = globalThis.UnifyTools;
  const byId = (id) => document.getElementById(id);

  function el(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'for') node.htmlFor = value;
      else if (key === 'class') node.className = value;
      else node.setAttribute(key, value);
    });
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function field(name, label, unit, type = 'number', options) {
    const wrapper = el('label', { class: 'field' });
    wrapper.append(document.createTextNode(`${label}${unit ? ` (${unit})` : ''}`));
    const input = type === 'select'
      ? el('select', { id: name, name, required: 'required' })
      : el('input', { id: name, name, type, required: 'required', step: type === 'number' ? 'any' : undefined });
    if (type === 'select') (options || []).forEach((option) => input.append(el('option', { value: option }, option)));
    if (unit && type !== 'select') input.setAttribute('aria-describedby', `${name}-unit`);
    wrapper.append(input);
    if (unit) wrapper.append(el('small', { id: `${name}-unit` }, `Unit: ${unit}`));
    return wrapper;
  }

  function checkbox(name, label) {
    const wrapper = el('label');
    wrapper.append(el('input', { type: 'checkbox', name, value: 'true' }), document.createTextNode(label));
    return wrapper;
  }

  function numberValue(form, name) {
    const value = form.elements[name].value;
    if (value === '') throw new RangeError(`${name} is required.`);
    return Number(value);
  }

  function checked(form, name) {
    return Boolean(form.elements[name]?.checked);
  }

  const configs = {
    bmi: [
      ['weight', 'Weight', 'kg'], ['height', 'Height', 'cm']
    ],
    bsa: [
      ['weight', 'Weight', 'kg'], ['height', 'Height', 'cm']
    ],
    gcs: [
      ['eye', 'Eye response', '1–4 points'], ['verbal', 'Verbal response', '1–5 points'], ['motor', 'Motor response', '1–6 points']
    ],
    qsofa: [
      ['rr', 'Respiratory rate', 'breaths/min'], ['sbp', 'Systolic BP', 'mmHg']
    ],
    curb65: [
      ['bun', 'BUN', 'mg/dL'], ['rr', 'Respiratory rate', 'breaths/min'], ['sbp', 'Systolic BP', 'mmHg'], ['dbp', 'Diastolic BP', 'mmHg'], ['age', 'Age', 'years']
    ],
    wells: [],
    chadsvasc: [['age', 'Age', 'years'], ['sex', 'Sex', null, 'select', ['male', 'female']]],
    egfr: [['creatinine', 'Creatinine', 'mg/dL'], ['age', 'Age', 'years'], ['sex', 'Sex', null, 'select', ['female', 'male']]],
    anion: [['sodium', 'Sodium', 'mEq/L'], ['chloride', 'Chloride', 'mEq/L'], ['bicarbonate', 'Bicarbonate', 'mEq/L']],
    calcium: [['calcium', 'Calcium', 'mg/dL'], ['albumin', 'Albumin', 'g/dL']],
    dose: [['weight', 'Weight', 'kg'], ['dose', 'Dose', 'mg/kg'], ['frequency', 'Frequency', 'times/day']],
    fluid: [['weight', 'Weight', 'kg'], ['rate', 'Fluid rate', 'mL/kg/hour'], ['hours', 'Duration', 'hours']],
    convert: [['value', 'Value', null], ['from', 'From unit', null, 'select', ['mg/dL', 'mmol/L', 'kg', 'lb', 'C', 'F']], ['to', 'To unit', null, 'select', ['mg/dL', 'mmol/L', 'kg', 'lb', 'C', 'F']]],
    lab: [['analyte', 'Analyte', null, 'select', ['haemoglobin', 'glucose']], ['ageGroup', 'Age group', null, 'select', ['adult', 'child']], ['sex', 'Sex', null, 'select', ['female', 'male']]]
  };

  const booleans = {
    qsofa: [['altered', 'Altered mentation']],
    curb65: [['confusion', 'Confusion']],
    wells: [
      ['activeCancer', 'Active cancer'], ['paralysisOrParesis', 'Paralysis or paresis'],
      ['bedriddenOrSurgery', 'Bedridden ≥3 days or major surgery'], ['tenderness', 'Deep-vein tenderness'],
      ['entireLegSwollen', 'Entire leg swollen'], ['calfSwelling', 'Calf swelling >3 cm'],
      ['pittingEdema', 'Pitting edema'], ['collateralVeins', 'Collateral superficial veins'],
      ['previousDvt', 'Previous DVT'], ['alternativeDiagnosisLikely', 'Alternative diagnosis at least as likely']
    ],
    chadsvasc: [
      ['chf', 'Congestive heart failure'], ['hypertension', 'Hypertension'], ['diabetes', 'Diabetes'],
      ['stroke', 'Stroke/TIA/systemic embolism'], ['vascular', 'Vascular disease']
    ]
  };

  function renderForm(tool) {
    const form = byId('toolForm');
    form.replaceChildren();
    const fields = configs[tool] || [];
    const row = el('div', { class: 'field-row' });
    fields.forEach(([name, label, unit, type, options]) => row.append(field(name, label, unit, type || 'number', options)));
    form.append(row);
    if (booleans[tool]?.length) {
      const grid = el('fieldset');
      grid.append(el('legend', {}, 'Criteria'));
      const checks = el('div', { class: 'check-grid' });
      booleans[tool].forEach(([name, label]) => checks.append(checkbox(name, label)));
      grid.append(checks);
      form.append(grid);
    }
    form.append(el('button', { class: 'submit', type: 'submit' }, 'Calculate'));
  }

  function formatResult(result) {
    if (typeof result.value === 'number') {
      const decimals = result.value >= 100 ? 1 : 2;
      return `${result.value.toFixed(decimals)} ${result.unit}`;
    }
    return `${result.value} ${result.unit}`;
  }

  function showResult(result) {
    byId('result').hidden = false;
    byId('resultValue').textContent = formatResult(result);
    byId('interpretation').textContent = result.interpretation;
    const steps = byId('steps');
    steps.replaceChildren();
    result.steps.forEach((step) => steps.append(el('li', {}, step)));
    const warnings = byId('warnings');
    warnings.replaceChildren();
    (result.warnings || []).forEach((warning) => warnings.append(el('li', {}, warning)));
    const source = byId('source');
    source.replaceChildren();
    const anchor = el('a', { href: result.source.url, target: '_blank', rel: 'noopener noreferrer' }, result.source.name);
    source.append(anchor, document.createTextNode(` — ${result.source.version}`));
  }

  function showError(error) {
    byId('result').hidden = false;
    byId('resultValue').textContent = 'Unable to calculate';
    byId('resultValue').className = 'error-text';
    byId('interpretation').textContent = error.message;
    byId('steps').replaceChildren();
    byId('warnings').replaceChildren();
    byId('source').textContent = '';
  }

  function calculate(tool, form) {
    const n = (name) => numberValue(form, name);
    switch (tool) {
      case 'bmi': return tools.bmi(n('weight'), n('height'));
      case 'bsa': return tools.bsa(n('weight'), n('height'));
      case 'gcs': return tools.gcs({ eye: n('eye'), verbal: n('verbal'), motor: n('motor') });
      case 'qsofa': return tools.qsofa({ respiratoryRate: n('rr'), systolicBp: n('sbp'), alteredMentation: checked(form, 'altered') });
      case 'curb65': return tools.curb65({ confusion: checked(form, 'confusion'), bunMgDl: n('bun'), respiratoryRate: n('rr'), systolicBp: n('sbp'), diastolicBp: n('dbp'), age: n('age') });
      case 'wells': return tools.wellsDvt({
        activeCancer: checked(form, 'activeCancer'), paralysisOrParesis: checked(form, 'paralysisOrParesis'),
        bedriddenOrSurgery: checked(form, 'bedriddenOrSurgery'), tenderness: checked(form, 'tenderness'),
        entireLegSwollen: checked(form, 'entireLegSwollen'), calfSwelling: checked(form, 'calfSwelling'),
        pittingEdema: checked(form, 'pittingEdema'), collateralVeins: checked(form, 'collateralVeins'),
        previousDvt: checked(form, 'previousDvt'), alternativeDiagnosisLikely: checked(form, 'alternativeDiagnosisLikely')
      });
      case 'chadsvasc': return tools.chadsvasc({
        congestiveHeartFailure: checked(form, 'chf'), hypertension: checked(form, 'hypertension'),
        age: n('age'), diabetes: checked(form, 'diabetes'), strokeTiaTe: checked(form, 'stroke'),
        vascularDisease: checked(form, 'vascular'), sex: form.elements.sex.value
      });
      case 'egfr': return tools.egfrCkdEpi({ creatinineMgDl: n('creatinine'), age: n('age'), sex: form.elements.sex.value });
      case 'anion': return tools.anionGap(n('sodium'), n('chloride'), n('bicarbonate'));
      case 'calcium': return tools.correctedCalcium(n('calcium'), n('albumin'));
      case 'dose': return tools.weightDose(n('weight'), n('dose'), n('frequency'));
      case 'fluid': return tools.fluidRate(n('weight'), n('rate'), n('hours'));
      case 'convert': return tools.convert(n('value'), form.elements.from.value, form.elements.to.value);
      case 'lab': return tools.labReferenceLookup({ analyte: form.elements.analyte.value, ageGroup: form.elements.ageGroup.value, sex: form.elements.sex.value });
      default: throw new RangeError('Choose a supported tool.');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const select = byId('toolSelect');
    renderForm(select.value);
    select.addEventListener('change', () => {
      byId('result').hidden = true;
      renderForm(select.value);
    });
    byId('toolForm').addEventListener('submit', (event) => {
      event.preventDefault();
      byId('resultValue').className = '';
      try {
        showResult(calculate(select.value, event.currentTarget));
      } catch (error) {
        showError(error);
      }
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/tools-sw.js').then(() => {
        byId('offlineStatus').textContent = 'Offline cache enabled';
      }).catch(() => {
        byId('offlineStatus').textContent = 'Offline cache unavailable';
      });
    } else {
      byId('offlineStatus').textContent = 'Offline cache unavailable';
    }
  });
})();
