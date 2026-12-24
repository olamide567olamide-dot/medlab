(function () {
  'use strict';

  const draftKey = 'unify-medlab-case-draft-v1';
  let result = null;
  let caseData = null;
  let feedbackMode = null;

  const byId = (id) => document.getElementById(id);

  function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
  }

  function setTextList(element, items) {
    element.replaceChildren();
    (Array.isArray(items) ? items : []).forEach((item) => {
      const li = document.createElement('li');
      li.textContent = item;
      element.append(li);
    });
  }

  function showError(message) {
    byId('loadingState').hidden = true;
    byId('errorState').hidden = false;
    byId('errorMessage').textContent = message;
  }

  function restoreDisplayUnits(savedCase) {
    const restored = JSON.parse(JSON.stringify(savedCase));
    const units = restored.displayUnits || { temperature: 'C', weight: 'kg', glucose: 'mmol/L' };
    const vitals = restored.vitals || {};
    if (!vitals.temperature && Object.hasOwn(vitals, 'temperatureC')) {
      const value = vitals.temperatureC;
      vitals.temperature = {
        value: value === null || value === undefined
          ? null
          : units.temperature === 'F' ? value * 9 / 5 + 32 : value,
        unit: units.temperature
      };
      delete vitals.temperatureC;
    }
    if (!vitals.weight && Object.hasOwn(vitals, 'weightKg')) {
      const value = vitals.weightKg;
      vitals.weight = {
        value: value === null || value === undefined
          ? null
          : units.weight === 'lb' ? value / 0.45359237 : value,
        unit: units.weight
      };
      delete vitals.weightKg;
    }
    (restored.investigations?.labs || []).forEach((lab) => {
      if (/glucose/i.test(lab.analyte) && lab.unit === 'mmol/L' && units.glucose === 'mg/dL') {
        ['value', 'referenceLow', 'referenceHigh'].forEach((key) => {
          if (lab[key] !== null && lab[key] !== undefined) {
            lab[key] = Math.round(lab[key] * 18.0182 * 1000) / 1000;
          }
        });
        lab.unit = 'mg/dL';
      }
    });
    return restored;
  }

  function render(answer) {
    result = answer;
    byId('loadingState').hidden = true;
    byId('report').hidden = false;
    byId('caseSummary').textContent = answer.summary;

    const redFlags = Array.isArray(answer.redFlags) ? answer.redFlags : [];
    byId('redFlagsSection').hidden = redFlags.length === 0;
    setTextList(byId('redFlagsList'), redFlags);

    const differentialContainer = byId('differentials');
    differentialContainer.replaceChildren();
    (answer.rankedDifferentials || []).forEach((item, index) => {
      const article = document.createElement('article');
      article.className = 'differential';
      article.innerHTML = `
        <h3><span>${escapeHtml(item.name)}</span><span class="rank">Rank ${index + 1}</span></h3>
        <p><strong>Evidence for:</strong> ${escapeHtml(item.reasoningFor)}</p>
        <p><strong>Evidence against:</strong> ${escapeHtml(item.reasoningAgainst)}</p>`;
      differentialContainer.append(article);
    });

    setTextList(byId('nextSteps'), answer.suggestedNextInvestigations);
    setTextList(byId('disciplineActions'), answer.disciplineSpecificActions);
    setTextList(byId('assessmentChanges'), answer.whatWouldChangeAssessment);

    const level = answer.uncertaintyLevel || 'moderate';
    const indicator = byId('uncertaintyIndicator');
    indicator.textContent = level;
    indicator.dataset.level = level;
    byId('uncertaintyText').textContent =
      level === 'high' ? 'Confidence is limited; interpret the output cautiously.'
        : level === 'low' ? 'The available evidence supports comparatively greater confidence.'
          : 'Some uncertainty remains; verify findings and context.';

    const sources = byId('sourcesList');
    sources.replaceChildren();
    (answer.sourcesUsed || []).forEach((source) => {
      const li = document.createElement('li');
      const url = typeof source.url === 'string' ? source.url : '';
      if (/^https?:\/\//i.test(url)) {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = source.title || source.source || url;
        li.append(anchor);
      } else {
        li.textContent = source.title || source.source || 'Source';
      }
      if (source.source) li.append(document.createTextNode(` — ${source.source}`));
      if (source.evidenceLevel) li.append(document.createTextNode(` (${source.evidenceLevel})`));
      sources.append(li);
    });
  }

  async function requestReasoning() {
    let draft;
    try {
      draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    } catch {
      showError('The local case draft could not be read.');
      return;
    }
    if (!draft?.caseData) {
      showError('No current de-identified case draft was found.');
      return;
    }
    caseData = restoreDisplayUnits(draft.caseData);
    const question = localStorage.getItem('unify-medic-reasoning-question')
      || 'Provide structured clinical reasoning for this simulated case.';
    const locale = document.documentElement.lang || 'en';

    try {
      const response = await fetch('/v1/ask', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, locale, caseData })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Clinical reasoning could not be generated.');
      render(payload);
    } catch (error) {
      showError(error.message);
    }
  }

  function reportText() {
    if (!result) return '';
    const lines = [
      'UNIFY MEDIC - Clinical Reasoning Report',
      '',
      'Case summary',
      result.summary,
      '',
      'Red flags',
      ...(result.redFlags || []).map((item) => `- ${item}`),
      '',
      'Ranked differentials',
      ...(result.rankedDifferentials || []).map((item, index) =>
        `${index + 1}. ${item.name}\nEvidence for: ${item.reasoningFor}\nEvidence against: ${item.reasoningAgainst}`),
      '',
      'Suggested next steps',
      ...(result.suggestedNextInvestigations || []).map((item) => `- ${item}`),
      '',
      'Discipline-specific actions',
      ...(result.disciplineSpecificActions || []).map((item) => `- ${item}`),
      '',
      `Uncertainty: ${result.uncertaintyLevel}`,
      'What would change the assessment',
      ...(result.whatWouldChangeAssessment || []).map((item) => `- ${item}`),
      '',
      'Sources',
      ...(result.sourcesUsed || []).map((item) => `- ${item.title || item.source || ''}${item.url ? `: ${item.url}` : ''}`),
      '',
      'Educational decision support only; not a substitute for professional judgment. Never use for emergencies.'
    ];
    return lines.join('\n');
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportText());
      byId('actionStatus').textContent = 'Report copied.';
    } catch {
      byId('actionStatus').textContent = 'Copy is unavailable in this browser.';
    }
  }

  async function downloadPdf() {
    if (typeof window.html2pdf !== 'function') {
      byId('actionStatus').textContent =
        'PDF download requires functional cookies. Enable them in Cookie settings, then try again. You can print instead.';
      return;
    }
    const report = byId('report');
    await window.html2pdf().set({
      filename: 'unify-medic-clinical-reasoning.pdf',
      margin: 10,
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    }).from(report).save();
  }

  async function saveCase() {
    if (!caseData) return;
    byId('actionStatus').textContent = 'Saving…';
    try {
      const response = await fetch('/v1/cases', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(caseData)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'The case could not be saved.');
      byId('actionStatus').textContent = 'Case saved to my cases.';
    } catch (error) {
      byId('actionStatus').textContent = error.message;
    }
  }

  function openFeedback(mode) {
    feedbackMode = mode;
    byId('feedbackReason').value = '';
    byId('feedbackReason').required = mode === 'report';
    byId('feedbackDialogTitle').textContent =
      mode === 'report' ? 'Report wrong or unsafe answer' : 'Feedback reason';
    byId('feedbackDialog').showModal();
  }

  async function submitFeedback(event) {
    event.preventDefault();
    if (!result?.sessionId) {
      byId('actionStatus').textContent = 'This answer cannot be associated with feedback.';
      byId('feedbackDialog').close();
      return;
    }
    const reason = byId('feedbackReason').value.trim();
    if (feedbackMode === 'report' && reason.length < 5) return;
    const category = feedbackMode === 'report'
      ? 'wrong_or_unsafe'
      : feedbackMode === 'up' ? 'helpful' : 'not_helpful';
    const rating = feedbackMode === 'up' ? 5 : feedbackMode === 'down' ? 1 : undefined;
    try {
      const response = await fetch('/v1/feedback', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiSessionId: result.sessionId,
          rating,
          reason,
          category
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Feedback could not be submitted.');
      byId('actionStatus').textContent = 'Thank you; feedback was submitted.';
    } catch (error) {
      byId('actionStatus').textContent = error.message;
    }
    byId('feedbackDialog').close();
  }

  document.addEventListener('DOMContentLoaded', () => {
    byId('copyButton').addEventListener('click', copyReport);
    byId('printButton').addEventListener('click', () => window.print());
    byId('pdfButton').addEventListener('click', downloadPdf);
    byId('saveCase').addEventListener('click', saveCase);
    byId('thumbsUp').addEventListener('click', () => openFeedback('up'));
    byId('thumbsDown').addEventListener('click', () => openFeedback('down'));
    byId('reportUnsafe').addEventListener('click', () => openFeedback('report'));
    byId('feedbackCancel').addEventListener('click', () => byId('feedbackDialog').close());
    byId('feedbackForm').addEventListener('submit', submitFeedback);
    requestReasoning();
  });
})();
