(function () {
  'use strict';
  const byId = (id) => document.getElementById(id);
  let catalog = { tracks: [], cases: [], quizzes: [] };
  let activeCase = null;
  let activeCaseId = null;
  let stepIndex = 0;
  let responses = {};

  function escapeHtml(value) {
    const node = document.createElement('div');
    node.textContent = value == null ? '' : String(value);
    return node.innerHTML;
  }

  async function api(path, options) {
    const response = await fetch(path, {
      credentials: 'include',
      headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
      ...options
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Learning request failed.');
    return payload;
  }

  function card(title, meta, actionText, action) {
    const element = document.createElement('article');
    element.className = 'card';
    element.innerHTML = `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(meta)}</p>`;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = actionText;
    button.addEventListener('click', action);
    element.append(button);
    return element;
  }

  async function loadCatalog() {
    byId('loading').hidden = false;
    byId('error').hidden = true;
    const params = new URLSearchParams();
    if (byId('disciplineFilter').value) params.set('discipline', byId('disciplineFilter').value);
    if (byId('difficultyFilter').value) params.set('difficulty', byId('difficultyFilter').value);
    try {
      catalog = await api(`/v1/learning/catalog${params.size ? `?${params}` : ''}`);
      renderCatalog();
      await loadAttempts();
    } catch (error) {
      byId('error').textContent = error.message;
      byId('error').hidden = false;
    } finally {
      byId('loading').hidden = true;
    }
  }

  function renderCatalog() {
    const tracks = byId('tracks');
    tracks.replaceChildren();
    (catalog.tracks || []).forEach((track) => {
      tracks.append(card(track.title, `${track.discipline} · ${track.difficulty}`, 'View', () => {
        byId('disciplineFilter').value = track.discipline;
        loadCatalog();
      }));
    });
    if (!catalog.tracks?.length) tracks.append(card('No tracks', 'Try another filter.', 'Clear filters', clearFilters));

    const cases = byId('cases');
    cases.replaceChildren();
    (catalog.cases || []).forEach((learningCase) => {
      cases.append(card(learningCase.title, learningCase.difficulty, 'Begin case', () => openCase(learningCase.id)));
    });
    if (!catalog.cases?.length) cases.append(card('No simulated cases', 'Content may not be published yet.', 'Reload', loadCatalog));

    const quizzes = byId('quizzes');
    quizzes.replaceChildren();
    const byTrack = new Map();
    (catalog.quizzes || []).forEach((question) => {
      if (!byTrack.has(question.track_id)) byTrack.set(question.track_id, []);
      byTrack.get(question.track_id).push(question);
    });
    byTrack.forEach((questions, trackId) => {
      const track = (catalog.tracks || []).find((item) => item.id === trackId);
      quizzes.append(card(track?.title || 'Quiz', `${questions.length} published questions · ${questions[0].difficulty}`, 'Start quiz', () => openQuiz(trackId, questions)));
    });
    if (!byTrack.size) quizzes.append(card('No quizzes', 'Content may not be published yet.', 'Reload', loadCatalog));
  }

  function clearFilters() {
    byId('disciplineFilter').value = '';
    byId('difficultyFilter').value = '';
    loadCatalog();
  }

  async function openCase(id) {
    try {
      const payload = await api(`/v1/learning/cases/${id}`);
      activeCase = payload.case;
      activeCaseId = id;
      stepIndex = 0;
      responses = {};
      byId('caseDialogTitle').textContent = activeCase.title;
      byId('caseDialog').showModal();
      renderCaseStep();
    } catch (error) {
      byId('error').textContent = error.message;
      byId('error').hidden = false;
    }
  }

  function renderStepper() {
    const stepper = byId('caseProgress');
    stepper.replaceChildren();
    (activeCase.steps || []).forEach((step, index) => {
      const span = document.createElement('span');
      span.textContent = step.title || `Step ${index + 1}`;
      if (index === stepIndex) span.className = 'active';
      stepper.append(span);
    });
  }

  function renderCaseStep(feedback) {
    renderStepper();
    const step = (activeCase.steps || [])[stepIndex];
    const content = byId('caseContent');
    content.replaceChildren();
    if (!step) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'case-step';
    wrapper.innerHTML = `<h3>${escapeHtml(step.title || `Step ${stepIndex + 1}`)}</h3><p>${escapeHtml(step.prompt || '')}</p>`;
    if (step.content) {
      const contentText = document.createElement('p');
      contentText.textContent = step.content;
      wrapper.append(contentText);
    }
    const choices = document.createElement('div');
    choices.className = 'choices';
    (step.choices || []).forEach((choice) => {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'case-choice';
      input.value = choice.id;
      input.checked = responses[step.id] === choice.id;
      input.addEventListener('change', () => { responses[step.id] = choice.id; });
      label.append(input, document.createTextNode(choice.text));
      choices.append(label);
    });
    wrapper.append(choices);
    if (feedback) {
      const item = feedback[step.id];
      if (item) {
        const panel = document.createElement('div');
        panel.className = `feedback${item.correct ? ' correct' : ''}`;
        panel.innerHTML = `<strong>${item.correct ? 'Correct' : 'Review this decision'}</strong><p>${escapeHtml(item.explanation)}</p>`;
        if (item.sources?.length) {
          const sources = document.createElement('div');
          sources.className = 'sources';
          item.sources.forEach((source) => {
            const link = document.createElement('a');
            link.href = source.url || '#';
            link.textContent = source.title || source.url || 'Source';
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            sources.append(link, document.createTextNode(' '));
          });
          panel.append(sources);
        }
        wrapper.append(panel);
      }
    }
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'button';
    next.textContent = stepIndex < activeCase.steps.length - 1 ? 'Next step' : 'Submit decisions';
    next.addEventListener('click', async () => {
      if (!responses[step.id]) {
        next.focus();
        return;
      }
      if (stepIndex < activeCase.steps.length - 1) {
        stepIndex += 1;
        renderCaseStep();
      } else {
        await submitCase();
      }
    });
    wrapper.append(next);
    content.append(wrapper);
  }

  async function submitCase() {
    try {
      const result = await api(`/v1/learning/cases/${activeCaseId}/attempt`, {
        method: 'POST',
        body: JSON.stringify({ responses })
      });
      stepIndex = 0;
      renderCaseStep(result.feedback);
      const notice = document.createElement('p');
      notice.textContent = `Attempt score: ${Number(result.attempt.score).toFixed(0)}%`;
      byId('caseContent').prepend(notice);
      await loadAttempts();
    } catch (error) {
      byId('error').textContent = error.message;
      byId('error').hidden = false;
    }
  }

  function openQuiz(trackId, questions) {
    const form = byId('quizForm');
    form.replaceChildren();
    questions.forEach((question, index) => {
      const fieldset = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = `${index + 1}. ${question.prompt}`;
      fieldset.append(legend);
      (question.options || []).forEach((option) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = question.id;
        input.value = option.id || option;
        label.append(input, document.createTextNode(option.text || option));
        fieldset.append(label);
      });
      form.append(fieldset);
    });
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'button';
    submit.textContent = 'Submit quiz';
    form.append(submit);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const answers = {};
      questions.forEach((question) => {
        const checked = form.querySelector(`input[name="${question.id}"]:checked`);
        if (checked) answers[question.id] = checked.value;
      });
      try {
        const result = await api(`/v1/learning/quiz/${trackId}/attempt`, {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        form.replaceChildren();
        Object.entries(result.feedback).forEach(([, item]) => {
          const panel = document.createElement('p');
          panel.textContent = `${item.correct ? 'Correct.' : 'Review.'} ${item.explanation}`;
          form.append(panel);
        });
        const score = document.createElement('strong');
        score.textContent = `Score: ${Number(result.attempt.score).toFixed(0)}%`;
        form.prepend(score);
        await loadAttempts();
      } catch (error) {
        byId('error').textContent = error.message;
        byId('error').hidden = false;
      }
    };
    byId('quizDialog').showModal();
  }

  async function loadAttempts() {
    try {
      const payload = await api('/v1/learning/attempts');
      const history = byId('attemptHistory');
      history.replaceChildren();
      if (!payload.attempts?.length) {
        history.textContent = 'No attempts yet.';
        return;
      }
      payload.attempts.forEach((attempt) => {
        const article = document.createElement('article');
        article.innerHTML = `<strong>${escapeHtml(attempt.track_title)}</strong> · ${escapeHtml(attempt.attempt_type)} · ${Number(attempt.score).toFixed(0)}%`;
        history.append(article);
      });
    } catch {
      byId('attemptHistory').textContent = 'Attempt history unavailable.';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    byId('disciplineFilter').addEventListener('change', loadCatalog);
    byId('difficultyFilter').addEventListener('change', loadCatalog);
    byId('closeCase').addEventListener('click', () => byId('caseDialog').close());
    byId('closeQuiz').addEventListener('click', () => byId('quizDialog').close());
    loadCatalog();
  });
})();
