(function initializeCaseBuilder(global) {
  const storageKey = 'unify-medlab-case-draft-v1';
  const stepCount = 7;
  const templateDefinitions = {
    medical: [
      ['reviewOfSystems', 'Review of systems'],
      ['clinicalQuestion', 'Clinical question']
    ],
    nursing: [
      ['nursingAssessment', 'Assessment (ADPIE)'],
      ['nursingDiagnosis', 'Nursing diagnosis'],
      ['nursingPlanning', 'Planning'],
      ['nursingImplementation', 'Implementation'],
      ['nursingEvaluation', 'Evaluation']
    ],
    laboratory: [
      ['testPurpose', 'Test purpose'],
      ['resultPattern', 'Result pattern and interpretation'],
      ['qualityNotes', 'Specimen or quality notes'],
      ['laboratoryQuestion', 'Interpretive question']
    ],
    public_health: [
      ['population', 'Population or group at risk'],
      ['exposure', 'Exposure and place or time pattern'],
      ['caseDefinition', 'Working case definition'],
      ['riskAssessment', 'Risk assessment'],
      ['outbreakActions', 'Surveillance or control actions']
    ]
  };
  const templateLabelKeys = {
    'Review of systems': 'reviewOfSystems',
    'Clinical question': 'clinicalQuestion',
    'Assessment (ADPIE)': 'nursingAssessment',
    'Nursing diagnosis': 'nursingDiagnosis',
    Planning: 'nursingPlanning',
    Implementation: 'nursingImplementation',
    Evaluation: 'nursingEvaluation',
    'Test purpose': 'testPurpose',
    'Result pattern and interpretation': 'resultPattern',
    'Specimen or quality notes': 'qualityNotes',
    'Interpretive question': 'laboratoryQuestion',
    'Population or group at risk': 'population',
    'Exposure and place or time pattern': 'exposure',
    'Working case definition': 'caseDefinition',
    'Risk assessment': 'riskAssessment',
    'Surveillance or control actions': 'outbreakActions'
  };
  const identifierPatterns = [
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    /\b(?:\+?\d[\d\s().-]{6,}\d)\b/,
    /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/,
    /\b(?:patient|client|subject)\s*(?:name\s*)?[:=-]?\s*[\p{Lu}][\p{Ll}'-]+\s+[\p{Lu}][\p{Ll}'-]+\b/iu,
    /\b(?:name|address|phone|mobile|mrn|medical record|record number|national id|passport)\s*[:#=-]\s*\S+/i,
    /\b\d{1,6}\s+(?:[\p{L}\d.'-]+\s+){0,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|apartment|apt)\b/iu
  ];

  function translate(key, fallback) {
    const message = global.unifyI18n?.t(`caseBuilder.${key}`);
    return !message || message === `caseBuilder.${key}` ? fallback : message;
  }

  function getElement(id) {
    return document.getElementById(id);
  }

  function getValue(id) {
    return getElement(id).value.trim();
  }

  function getNumber(id) {
    const value = getValue(id);
    if (value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : NaN;
  }

  function hasIdentifier(value) {
    const pending = [value];
    while (pending.length > 0) {
      const current = pending.pop();
      if (typeof current === 'string'
        && identifierPatterns.some((pattern) => pattern.test(current))) return true;
      if (Array.isArray(current)) pending.push(...current);
      else if (current && typeof current === 'object') pending.push(...Object.values(current));
    }
    return false;
  }

  function readRows(containerId, selector, keys, convert) {
    return Array.from(document.querySelectorAll(`#${containerId} .repeating-row`))
      .map((row) => {
        const result = {};
        keys.forEach((key) => {
          const field = row.querySelector(`[${selector}="${key}"]`);
          result[key] = field.type === 'number' ? (field.value === '' ? null : Number(field.value)) : field.value.trim();
        });
        return convert ? convert(result) : result;
      })
      .filter((row) => selector === 'data-lab'
        ? row.analyte !== '' || [row.value, row.referenceLow, row.referenceHigh, row.interpretation]
          .some((value) => value !== '' && value !== null)
        : Object.values(row).some((value) => value !== '' && value !== null));
  }

  function collectCaseData() {
    captureTemplateFields();
    const templateData = {};
    Object.assign(templateData, templateDrafts);
    const labs = readRows(
      'labsList',
      'data-lab',
      ['analyte', 'value', 'referenceLow', 'referenceHigh', 'unit', 'interpretation']
    );
    const imaging = readRows('imagingList', 'data-imaging', ['modality', 'bodyRegion', 'findings']);
    const medicines = readRows('medicinesList', 'data-medicine', ['name', 'dose', 'route', 'frequency']);

    return {
      title: getValue('caseTitle') || 'Untitled simulated case',
      discipline: getElement('caseDiscipline').value,
      template: getElement('caseTemplate').value,
      presentingComplaint: {
        complaint: getValue('complaint'),
        onset: getValue('onset'),
        duration: getValue('duration'),
        severity: getElement('complaintSeverity').value
      },
      history: {
        currentSymptoms: getValue('currentSymptoms'),
        relevantNegatives: getValue('relevantNegatives'),
        pastMedicalHistory: getValue('pastMedicalHistory'),
        familyHistory: getValue('familyHistory'),
        socialHistory: getValue('socialHistory'),
        allergies: getValue('allergies')
      },
      vitals: {
        temperature: { value: getNumber('temperatureValue'), unit: getElement('temperatureUnit').value },
        systolicBloodPressure: getNumber('systolicBloodPressure'),
        diastolicBloodPressure: getNumber('diastolicBloodPressure'),
        pulseBpm: getNumber('pulseBpm'),
        respiratoryRate: getNumber('respiratoryRate'),
        oxygenSaturation: getNumber('oxygenSaturation'),
        weight: { value: getNumber('weightValue'), unit: getElement('weightUnit').value }
      },
      examination: {
        summary: getValue('examinationSummary'),
        systems: getValue('examinationSystems')
      },
      investigations: { labs, imaging },
      medicines,
      context: {
        ageBand: getElement('ageBand').value,
        sex: getElement('caseSex').value,
        pregnancyStatus: getElement('pregnancyStatus').value,
        setting: getElement('caseSetting').value,
        countryRegion: getValue('countryRegion')
      },
      displayUnits: {
        temperature: getElement('temperatureUnit').value,
        weight: getElement('weightUnit').value,
        glucose: getElement('glucoseUnit').value
      },
      templateData
    };
  }

  function canonicalize(caseData) {
    const canonical = JSON.parse(JSON.stringify(caseData));
    const temperature = canonical.vitals.temperature;
    canonical.vitals.temperatureC = temperature.value === null
      ? null
      : round(temperature.unit === 'F' ? (temperature.value - 32) * 5 / 9 : temperature.value, 2);
    const weight = canonical.vitals.weight;
    canonical.vitals.weightKg = weight.value === null
      ? null
      : round(weight.unit === 'lb' ? weight.value * 0.45359237 : weight.value, 3);
    delete canonical.vitals.temperature;
    delete canonical.vitals.weight;
    canonical.investigations.labs = canonical.investigations.labs.map((lab) => {
      if (!/glucose/i.test(lab.analyte) || lab.unit.toLowerCase() !== 'mg/dl') return lab;
      return {
        ...lab,
        value: convertGlucose(lab.value, 'mg/dL', 'mmol/L'),
        referenceLow: convertGlucose(lab.referenceLow, 'mg/dL', 'mmol/L'),
        referenceHigh: convertGlucose(lab.referenceHigh, 'mg/dL', 'mmol/L'),
        unit: 'mmol/L'
      };
    });
    return canonical;
  }

  function round(value, precision) {
    const factor = 10 ** precision;
    return Math.round(value * factor) / factor;
  }

  function convertGlucose(value, from, to) {
    if (value === null || from === to) return value;
    return round(from === 'mg/dL' ? value / 18.0182 : value * 18.0182, 3);
  }

  function identifierWarning(show) {
    const warning = getElement('identifierWarning');
    warning.hidden = !show;
    getElement('submitDiagnosisButton').disabled = show || !global.caseBuilderDatabaseReady;
    getElement('saveCaseButton').disabled = show;
  }

  function showStatus(message) {
    getElement('caseSaveStatus').textContent = message;
  }

  function showSignInStatus(message) {
    const status = getElement('caseSaveStatus');
    status.replaceChildren(document.createTextNode(`${message} `));
    const link = document.createElement('a');
    link.href = 'login.html';
    link.textContent = translate('signIn', 'Sign in');
    status.appendChild(link);
  }

  function showFormError(message) {
    const error = getElement('formError');
    error.textContent = message;
    error.hidden = !message;
  }

  function setStep(index, focusHeading) {
    const safeIndex = Math.max(0, Math.min(stepCount - 1, index));
    currentStep = safeIndex;
    document.querySelectorAll('.case-step[data-step]').forEach((section) => {
      section.hidden = Number(section.dataset.step) !== safeIndex;
    });
    document.querySelectorAll('[data-step-target]').forEach((button) => {
      if (Number(button.dataset.stepTarget) === safeIndex) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    getElement('previousStepButton').disabled = safeIndex === 0;
    getElement('nextStepButton').hidden = safeIndex === stepCount - 1;
    getElement('submitDiagnosisButton').hidden = safeIndex !== stepCount - 1;
    getElement('stepProgress').textContent = translate('stepProgress', `Step ${safeIndex + 1} of ${stepCount}`)
      .replace('{current}', String(safeIndex + 1))
      .replace('{total}', String(stepCount));
    if (focusHeading) {
      const heading = document.querySelector(`.case-step[data-step="${safeIndex}"] h2`);
      heading?.focus();
    }
  }

  function validateVitals() {
    const data = collectCaseData();
    const { vitals } = data;
    const errors = [];
    const temp = vitals.temperature.value;
    if (temp !== null && (Number.isNaN(temp)
      || temp < (vitals.temperature.unit === 'F' ? -58 : -50)
      || temp > (vitals.temperature.unit === 'F' ? 140 : 60))) errors.push('Enter a temperature within the supported range.');
    const weight = vitals.weight.value;
    if (weight !== null && (Number.isNaN(weight)
      || weight < (vitals.weight.unit === 'lb' ? 0.22 : 0.1)
      || weight > (vitals.weight.unit === 'lb' ? 2204.62 : 1000))) errors.push('Enter a weight within the supported range.');
    const ranges = [
      ['Systolic blood pressure', vitals.systolicBloodPressure, 40, 300],
      ['Diastolic blood pressure', vitals.diastolicBloodPressure, 20, 200],
      ['Pulse', vitals.pulseBpm, 0, 300],
      ['Respiratory rate', vitals.respiratoryRate, 0, 100],
      ['Oxygen saturation', vitals.oxygenSaturation, 0, 100]
    ];
    ranges.forEach(([label, value, min, max]) => {
      if (value !== null && (!Number.isFinite(value) || value < min || value > max)) {
        errors.push(`${label} is outside the supported range.`);
      }
    });
    if (vitals.systolicBloodPressure !== null && vitals.diastolicBloodPressure !== null
      && vitals.systolicBloodPressure < vitals.diastolicBloodPressure) {
      errors.push('Systolic pressure must be greater than diastolic pressure.');
    }
    data.investigations.labs.forEach((lab) => {
      const analyte = lab.analyte;
      const labValues = [lab.value, lab.referenceLow, lab.referenceHigh];
      if (labValues.some((value) => value !== null && (!Number.isFinite(value) || value < 0))) {
        errors.push('Laboratory values must be non-negative numbers.');
      }
      const glucoseLimit = lab.unit.toLowerCase() === 'mg/dl' ? 2000 : 110;
      const maximum = /glucose/i.test(analyte) && ['mg/dl', 'mmol/l'].includes(lab.unit.toLowerCase())
        ? glucoseLimit
        : 10000000;
      if (analyte && labValues.some((value) => value !== null && value > maximum)) {
        errors.push('A laboratory value is outside the supported range.');
      }
      if (lab.referenceLow !== null && lab.referenceHigh !== null && lab.referenceLow > lab.referenceHigh) {
        errors.push('Reference low must not exceed reference high.');
      }
    });
    const incompleteLab = Array.from(document.querySelectorAll('#labsList .lab-row')).some((row) => {
      const analyte = row.querySelector('[data-lab="analyte"]').value.trim();
      const hasNumber = ['value', 'referenceLow', 'referenceHigh']
        .some((key) => row.querySelector(`[data-lab="${key}"]`).value.trim() !== '');
      const hasInterpretation = row.querySelector('[data-lab="interpretation"]').value.trim() !== '';
      return (hasNumber || hasInterpretation) && !analyte;
    });
    if (incompleteLab) errors.push('Add an analyte name for each laboratory value.');
    return errors;
  }

  function validateCurrentStep() {
    identifierWarning(hasIdentifier(collectCaseData()));
    const errors = currentStep === 2 || currentStep === 4 ? validateVitals() : [];
    showFormError(errors[0] || '');
    return errors.length === 0;
  }

  function validateForSubmission(caseData) {
    if (hasIdentifier(caseData)) {
      identifierWarning(true);
      return 'Possible identifying information detected. Remove it before continuing or saving.';
    }
    identifierWarning(false);
    if (!caseData.presentingComplaint.complaint) return 'Enter a presenting complaint before generating the report.';
    const errors = validateVitals();
    return errors[0] || '';
  }

  function createRepeatingRow(templateId, listId, selector, values = {}) {
    const template = getElement(templateId);
    const row = template.content.firstElementChild.cloneNode(true);
    const index = rowSequence++;
    row.querySelectorAll(`[${selector}]`).forEach((field, fieldIndex) => {
      const key = field.getAttribute(selector);
      const prefix = selector.replace('data-', '');
      field.id = `${prefix}-${index}-${key}`;
      const fieldLabel = field.closest('.field').querySelector('label');
      if (fieldLabel) fieldLabel.htmlFor = field.id;
      if (Object.prototype.hasOwnProperty.call(values, key) && values[key] !== null) {
        field.value = values[key];
      }
      if (field.type === 'number' && values[key] === null) field.value = '';
      if (selector === 'data-lab' && key === 'unit' && !values.unit) {
        field.value = getElement('glucoseUnit').value;
      }
      field.dataset.rowField = String(fieldIndex);
      const label = field.closest('.field')?.querySelector('[data-i18n]');
      if (label) {
        label.textContent = translate(
          label.dataset.i18n.replace('caseBuilder.', ''),
          label.textContent
        );
      }
    });
    getElement(listId).appendChild(row);
  }

  function renderTemplateFields(template, values = {}) {
    const container = getElement('templateFields');
    container.replaceChildren();
    const heading = document.createElement('h3');
    heading.textContent = translate('templateSpecific', 'Template-specific details');
    container.appendChild(heading);
    (templateDefinitions[template] || templateDefinitions.medical).forEach(([key, fallbackLabel]) => {
      const field = document.createElement('div');
      field.className = 'field';
      const label = document.createElement('label');
      const input = document.createElement('textarea');
      const id = `template-${key}`;
      label.htmlFor = id;
      label.textContent = translate(`templates.${templateLabelKeys[fallbackLabel]}`, fallbackLabel);
      input.id = id;
      input.maxLength = 2000;
      input.dataset.templateField = key;
      input.value = values[key] || templateDrafts[key] || '';
      field.append(label, input);
      container.appendChild(field);
    });
  }

  function captureTemplateFields() {
      document.querySelectorAll('[data-template-field]').forEach((field) => {
        templateDrafts[field.dataset.templateField] = field.value.trim();
      });
  }

  function addBlankRows() {
    createRepeatingRow('labRowTemplate', 'labsList', 'data-lab');
    createRepeatingRow('imagingRowTemplate', 'imagingList', 'data-imaging');
    createRepeatingRow('medicineRowTemplate', 'medicinesList', 'data-medicine');
  }

  function localeUnits() {
    const locale = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
    const imperial = /^(en-us|en-lr|my-mm)(?:-|$)/i.test(locale);
    return {
      temperature: imperial ? 'F' : 'C',
      weight: imperial ? 'lb' : 'kg',
      glucose: imperial ? 'mg/dL' : 'mmol/L'
    };
  }

  function setUnits(units = localeUnits()) {
    getElement('temperatureUnit').value = units.temperature;
    getElement('weightUnit').value = units.weight;
    getElement('glucoseUnit').value = units.glucose;
  }

  function resetForm() {
    window.clearTimeout(localSaveTimer);
    window.clearTimeout(serverSaveTimer);
    getElement('diagnosisForm').reset();
    currentCaseId = null;
    templateDrafts = {};
    setUnits();
    getElement('labsList').replaceChildren();
    getElement('imagingList').replaceChildren();
    getElement('medicinesList').replaceChildren();
    addBlankRows();
    renderTemplateFields('medical');
    getElement('savedCaseSelect').value = '';
    getElement('duplicateCaseButton').disabled = true;
    showFormError('');
    identifierWarning(false);
    setStep(0, false);
    dirtySinceLoad = false;
    storeLocalDraft();
  }

  function setNumber(id, value) {
    getElement(id).value = value === null || value === undefined ? '' : String(value);
  }

  function setText(id, value) {
    getElement(id).value = value || '';
  }

  function applyCase(caseData) {
    const data = caseData || {};
    const defaults = localeUnits();
    const units = data.displayUnits || defaults;
    setUnits(units);
    setText('caseTitle', data.title);
    getElement('caseDiscipline').value = data.discipline || 'other';
    getElement('caseTemplate').value = data.template || 'medical';
    const complaint = data.presentingComplaint || {};
    setText('complaint', complaint.complaint);
    setText('onset', complaint.onset);
    setText('duration', complaint.duration);
    getElement('complaintSeverity').value = complaint.severity || 'not_specified';
    const history = data.history || {};
    ['currentSymptoms', 'relevantNegatives', 'pastMedicalHistory', 'familyHistory', 'socialHistory', 'allergies']
      .forEach((key) => setText(key, history[key]));
    const vitals = data.vitals || {};
    let tempValue = vitals.temperature?.value;
    if (tempValue === undefined) {
      tempValue = vitals.temperatureC;
      if (tempValue !== null && units.temperature === 'F') tempValue = tempValue * 9 / 5 + 32;
    }
    let weightValue = vitals.weight?.value;
    if (weightValue === undefined) {
      weightValue = vitals.weightKg;
      if (weightValue !== null && units.weight === 'lb') weightValue /= 0.45359237;
    }
    setNumber('temperatureValue', tempValue);
    setNumber('weightValue', weightValue);
    const vitalFields = ['systolicBloodPressure', 'diastolicBloodPressure', 'pulseBpm', 'respiratoryRate', 'oxygenSaturation'];
    vitalFields.forEach((key) => setNumber(key, vitals[key]));
    const examination = data.examination || {};
    setText('examinationSummary', examination.summary);
    setText('examinationSystems', examination.systems);
    getElement('labsList').replaceChildren();
    (data.investigations?.labs || []).forEach((lab) => {
      const entry = { ...lab };
      if (/glucose/i.test(entry.analyte) && units.glucose === 'mg/dL' && entry.unit === 'mmol/L') {
        entry.value = convertGlucose(entry.value, 'mmol/L', 'mg/dL');
        entry.referenceLow = convertGlucose(entry.referenceLow, 'mmol/L', 'mg/dL');
        entry.referenceHigh = convertGlucose(entry.referenceHigh, 'mmol/L', 'mg/dL');
        entry.unit = 'mg/dL';
      }
      createRepeatingRow('labRowTemplate', 'labsList', 'data-lab', entry);
    });
    getElement('imagingList').replaceChildren();
    (data.investigations?.imaging || []).forEach((item) => {
      createRepeatingRow('imagingRowTemplate', 'imagingList', 'data-imaging', item);
    });
    getElement('medicinesList').replaceChildren();
    (data.medicines || []).forEach((item) => {
      createRepeatingRow('medicineRowTemplate', 'medicinesList', 'data-medicine', item);
    });
    if (getElement('labsList').childElementCount === 0
      || getElement('imagingList').childElementCount === 0
      || getElement('medicinesList').childElementCount === 0) addMissingRows();
    const context = data.context || {};
    getElement('ageBand').value = context.ageBand || 'not_specified';
    getElement('caseSex').value = context.sex || 'not_specified';
    getElement('pregnancyStatus').value = context.pregnancyStatus || 'not_specified';
    getElement('caseSetting').value = context.setting || 'not_specified';
    setText('countryRegion', context.countryRegion);
    templateDrafts = { ...(data.templateData || {}) };
    renderTemplateFields(data.template || 'medical', templateDrafts);
    currentCaseId = data.id || null;
    getElement('duplicateCaseButton').disabled = !currentCaseId;
    getElement('savedCaseSelect').value = currentCaseId || '';
    setStep(0, false);
    identifierWarning(hasIdentifier(collectCaseData()));
  }

  function addMissingRows() {
    if (!getElement('labsList').childElementCount) createRepeatingRow('labRowTemplate', 'labsList', 'data-lab');
    if (!getElement('imagingList').childElementCount) createRepeatingRow('imagingRowTemplate', 'imagingList', 'data-imaging');
    if (!getElement('medicinesList').childElementCount) createRepeatingRow('medicineRowTemplate', 'medicinesList', 'data-medicine');
  }

  function storeLocalDraft() {
    const data = collectCaseData();
    if (hasIdentifier(data)) {
      identifierWarning(true);
      showStatus(translate('removeIdentifierBeforeSave', 'Draft not saved. Remove possible identifying information first.'));
      return false;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        caseId: currentCaseId,
        caseData: canonicalize(data)
      }));
      return true;
    } catch {
      showStatus(translate('localSaveUnavailable', 'This browser could not save a local draft.'));
      return false;
    }
  }

  function restoreLocalDraft() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (!saved || !saved.caseData) return;
      currentCaseId = saved.caseId || null;
      applyCase({ ...saved.caseData, id: currentCaseId });
      dirtySinceLoad = true;
      showStatus(translate('draftRestored', 'Local draft restored on this device.'));
    } catch {
      localStorage.removeItem(storageKey);
      showStatus(translate('draftRestoreFailed', 'A local draft could not be restored.'));
    }
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type !== 'CLEAR_PRIVATE_DATA') return;
      try {
        localStorage.removeItem(storageKey);
        authenticatedUserId = null;
        currentCaseId = null;
        showStatus(translate('localDraftCleared', 'Local case draft cleared after sign out.'));
      } catch {
        showStatus(translate('localDraftClearFailed', 'Sign out succeeded, but this browser could not clear the local case draft.'));
      }
    });
  }

  function populateCaseList(cases) {
    const select = getElement('savedCaseSelect');
    const selected = currentCaseId;
    select.replaceChildren(new Option(translate('newCase', 'New case'), ''));
    cases.forEach((savedCase) => {
      const option = new Option(savedCase.title || 'Untitled simulated case', savedCase.id);
      select.add(option);
    });
    if (selected && cases.some((savedCase) => savedCase.id === selected)) select.value = selected;
    getElement('duplicateCaseButton').disabled = !currentCaseId;
  }

  async function parseResponse(response) {
    const body = await response.json().catch(() => ({}));
    return { response, body };
  }

  async function fetchCaseList() {
    try {
      const { response, body } = await parseResponse(await fetch('/v1/cases', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      }));
      if (response.status === 401) {
        authState = 'guest';
        showSignInStatus(translate('guestDraftStatus', 'Drafts save on this device.'));
        return;
      }
      if (!response.ok) {
        authState = 'unavailable';
        showStatus(body.error || 'Saved cases could not be loaded.');
        return;
      }
      const identityResponse = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (!identityResponse.ok) {
        authState = 'guest';
        return;
      }
      const identity = await identityResponse.json();
      authenticatedUserId = identity.user?.id || null;
      if (!authenticatedUserId) {
        authState = 'unavailable';
        showStatus('Your account could not be verified. Draft sync is disabled.');
        return;
      }
      authState = 'authenticated';
      savedCases = body.cases || [];
      populateCaseList(savedCases);
      if (currentCaseId && !savedCases.some((savedCase) => savedCase.id === currentCaseId)) currentCaseId = null;
    } catch {
      authState = 'unavailable';
      showStatus(translate('serverUnavailable', 'Server connection unavailable. Your draft remains on this device.'));
    }
  }

  async function requestCase(url, method, data) {
    const options = {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    };
    if (data) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
    return parseResponse(await fetch(url, options));
  }

  async function saveToServer(force) {
    const caseData = collectCaseData();
    if (hasIdentifier(caseData)) {
      identifierWarning(true);
      return false;
    }
    const rangeError = validateVitals()[0];
    if (rangeError) {
      if (force) showFormError(rangeError);
      return false;
    }
    if (authState !== 'authenticated') {
      if (force) showSignInStatus(translate('signInToSave', 'Draft saved on this device.'));
      return false;
    }
    const method = currentCaseId ? 'PUT' : 'POST';
    const url = currentCaseId ? `/v1/cases/${encodeURIComponent(currentCaseId)}` : '/v1/cases';
    try {
      let { response, body } = await requestCase(url, method, caseData);
      if (response.status === 404 && currentCaseId) {
        currentCaseId = null;
        ({ response, body } = await requestCase('/v1/cases', 'POST', caseData));
      }
      if (response.status === 401) {
        authState = 'guest';
        if (force) showSignInStatus(translate('signInToSave', 'Draft saved on this device.'));
        return false;
      }
      if (!response.ok) {
        showStatus(body.error || translate('serverSaveFailed', 'The case could not be saved to your account.'));
        if (body.code === 'POTENTIAL_IDENTIFIER') identifierWarning(true);
        return false;
      }
      currentCaseId = body.case.id;
      getElement('duplicateCaseButton').disabled = false;
      storeLocalDraft();
      await fetchCaseList();
      getElement('savedCaseSelect').value = currentCaseId;
      showStatus(translate('savedToAccount', 'Case draft saved to your account.'));
      return true;
    } catch {
      if (authState === 'authenticated' && authenticatedUserId && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'QUEUE_CASE_DRAFT',
          endpoint: url,
          method,
          accountId: authenticatedUserId,
          data: caseData
        });
        showStatus(translate('draftQueued', 'Draft queued and will sync when online.'));
        return false;
      }
      showStatus(translate('serverUnavailable', 'Server connection unavailable. Your draft remains on this device.'));
      return false;
    }
  }

  function scheduleLocalSave() {
    window.clearTimeout(localSaveTimer);
    localSaveTimer = window.setTimeout(storeLocalDraft, 250);
  }

  function scheduleServerSave() {
    if (authState !== 'authenticated') return;
    window.clearTimeout(serverSaveTimer);
    serverSaveTimer = window.setTimeout(async () => {
      if (saving) {
        savePending = true;
        return;
      }
      saving = true;
      await saveToServer(false);
      saving = false;
      if (savePending) {
        savePending = false;
        scheduleServerSave();
      }
    }, 1000);
  }

  async function loadCase(caseId) {
    if (!caseId) {
      resetForm();
      return;
    }
    try {
      const { response, body } = await requestCase(`/v1/cases/${encodeURIComponent(caseId)}`, 'GET');
      if (!response.ok) {
        showStatus(body.error || translate('loadCaseFailed', 'The selected case could not be loaded.'));
        return;
      }
      applyCase(body.case);
      dirtySinceLoad = false;
      storeLocalDraft();
      showStatus(translate('draftLoaded', 'Case loaded.'));
    } catch {
      showStatus(translate('serverUnavailable', 'Server connection unavailable. Your draft remains on this device.'));
    }
  }

  async function duplicateCase() {
    if (!currentCaseId || authState !== 'authenticated') {
      showSignInStatus(translate('signInToDuplicate', 'Sign in and select a saved case to duplicate it.'));
      return;
    }
    try {
      const { response, body } = await requestCase(
        `/v1/cases/${encodeURIComponent(currentCaseId)}/duplicate`,
        'POST'
      );
      if (!response.ok) {
        showStatus(body.error || translate('duplicateFailed', 'The case could not be duplicated.'));
        return;
      }
      applyCase(body.case);
      savedCases.push(body.case);
      populateCaseList(savedCases);
      getElement('savedCaseSelect').value = body.case.id;
      storeLocalDraft();
      showStatus(translate('duplicateSaved', 'A duplicate case was saved.'));
    } catch {
      showStatus(translate('serverUnavailable', 'Server connection unavailable. Your draft remains on this device.'));
    }
  }

  function bindEvents() {
    const form = getElement('diagnosisForm');
    form.addEventListener('input', onFormChange);
    form.addEventListener('change', onFormChange);
    getElement('caseTemplate').addEventListener('change', () => {
      captureTemplateFields();
      renderTemplateFields(getElement('caseTemplate').value);
      onFormChange();
    });
    getElement('glucoseUnit').addEventListener('change', () => {
      document.querySelectorAll('#labsList [data-lab="analyte"]').forEach((analyte) => {
        if (/glucose/i.test(analyte.value)) {
          analyte.closest('.lab-row').querySelector('[data-lab="unit"]').value = getElement('glucoseUnit').value;
        }
      });
      onFormChange();
    });
    getElement('nextStepButton').addEventListener('click', () => {
      if (!validateCurrentStep()) return;
      setStep(currentStep + 1, true);
    });
    getElement('previousStepButton').addEventListener('click', () => setStep(currentStep - 1, true));
    document.querySelectorAll('[data-step-target]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = Number(button.dataset.stepTarget);
        if (target > currentStep && !validateCurrentStep()) return;
        setStep(target, true);
      });
    });
    getElement('addLabButton').addEventListener('click', () => createRepeatingRow('labRowTemplate', 'labsList', 'data-lab'));
    getElement('addImagingButton').addEventListener('click', () => createRepeatingRow('imagingRowTemplate', 'imagingList', 'data-imaging'));
    getElement('addMedicineButton').addEventListener('click', () => createRepeatingRow('medicineRowTemplate', 'medicinesList', 'data-medicine'));
    form.addEventListener('click', (event) => {
      if (!event.target.classList.contains('remove-row')) return;
      event.target.closest('.repeating-row').remove();
      onFormChange();
    });
    getElement('newCaseButton').addEventListener('click', resetForm);
    getElement('saveCaseButton').addEventListener('click', async () => {
      window.clearTimeout(serverSaveTimer);
      identifierWarning(hasIdentifier(collectCaseData()));
      if (hasIdentifier(collectCaseData())) return;
      const rangeError = validateVitals()[0];
      if (rangeError) {
        showFormError(rangeError);
        return;
      }
      storeLocalDraft();
      await saveToServer(true);
    });
    getElement('duplicateCaseButton').addEventListener('click', duplicateCase);
    getElement('savedCaseSelect').addEventListener('change', (event) => loadCase(event.target.value));
    setStep(0, false);
  }

  function onFormChange() {
    dirtySinceLoad = true;
    const data = collectCaseData();
    const blocked = hasIdentifier(data);
    identifierWarning(blocked);
    if (blocked) {
      showStatus(translate('removeIdentifierBeforeSave', 'Draft not saved. Remove possible identifying information first.'));
      return;
    }
    if (validateVitals().length > 0) return;
    showFormError('');
    scheduleLocalSave();
    scheduleServerSave();
  }

  function initialize() {
    setUnits();
    addBlankRows();
    renderTemplateFields(getElement('caseTemplate').value);
    bindEvents();
    restoreLocalDraft();
    fetchCaseList().then(() => {
      if (dirtySinceLoad) scheduleServerSave();
    });
  }

  let currentStep = 0;
  let rowSequence = 0;
  let templateDrafts = {};
  let currentCaseId = null;
  let authenticatedUserId = null;
  let savedCases = [];
  let authState = 'checking';
  let dirtySinceLoad = false;
  let localSaveTimer;
  let serverSaveTimer;
  let saving = false;
  let savePending = false;

  global.caseBuilderDatabaseReady = false;
  global.caseBuilder = {
    collectCaseData,
    validateForSubmission,
    saveCurrentDraft: async () => {
      storeLocalDraft();
      return saveToServer(true);
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', initialize);
})(typeof window === 'undefined' ? globalThis : window);
