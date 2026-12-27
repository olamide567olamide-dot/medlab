(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var TRACKS = { all: 'All tracks', medicine_surgery: 'Medicine & Surgery', nursing: 'Nursing', medical_lab_science: 'Medical Laboratory Science', public_health: 'Public Health' };
  var cases = [], current = null, stepIndex = 0, answers = [], track = 'all', checked = false;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(view) { ['#libraryView', '#runnerView', '#summaryView'].forEach(function (s) { $(s).hidden = s !== view; }); window.scrollTo({ top: 0 }); }

  function renderChips() {
    var wrap = $('#trackChips'); wrap.innerHTML = '';
    Object.keys(TRACKS).forEach(function (k) {
      var b = el('button', 'tab', TRACKS[k]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(k === track));
      b.addEventListener('click', function () { track = k; renderChips(); renderLibrary(); });
      wrap.appendChild(b);
    });
  }
  function renderLibrary() {
    var grid = $('#caseGrid'); grid.innerHTML = '';
    var list = cases.filter(function (c) { return track === 'all' || c.track === track; });
    $('#caseCount').textContent = list.length + (list.length === 1 ? ' case' : ' cases');
    if (!list.length) { grid.appendChild(el('p', 'empty-state', 'No cases in this track yet.')); return; }
    list.forEach(function (c) {
      var card = el('article', 'panel card-hover');
      var icon = el('span', 'icon-circle', TRACKS[c.track].charAt(0)); icon.setAttribute('aria-hidden', 'true');
      var tag = el('span', 'tag' + (c.level === 'Beginner' ? ' tag-low' : c.level === 'Advanced' ? ' tag-high' : ' tag-medium'), c.level);
      var h = el('h3', null, c.title);
      var meta = el('p', 'muted', TRACKS[c.track] + ' \u00b7 ' + c.steps.length + ' steps \u00b7 about ' + c.minutes + ' min');
      var p = el('p', null, c.summary);
      var btn = el('button', 'btn btn-sm', 'Start case'); btn.type = 'button';
      btn.addEventListener('click', function () { start(c); });
      [icon, tag, h, meta, p, btn].forEach(function (n, i) { card.appendChild(n); });
      grid.appendChild(card);
    });
  }

  function start(c) { current = c; stepIndex = 0; answers = []; renderStep(); show('#runnerView'); }

  function renderStep() {
    checked = false;
    var step = current.steps[stepIndex];
    $('#caseTitle').textContent = current.title;
    var steps = $('#stepper'); steps.innerHTML = '';
    current.steps.forEach(function (s, i) { steps.appendChild(el('li', 'step' + (i < stepIndex ? ' is-done' : i === stepIndex ? ' is-active' : ''), s.title)); });
    $('#progressBar').style.width = Math.round((stepIndex / current.steps.length) * 100) + '%';
    $('#progress').setAttribute('aria-valuenow', String(Math.round((stepIndex / current.steps.length) * 100)));
    $('#stepText').textContent = step.text;
    $('#stepQuestion').textContent = step.question;
    var box = $('#choices'); box.innerHTML = '';
    step.choices.forEach(function (c, i) {
      var label = el('label', 'choice'); var input = document.createElement('input'); input.type = 'radio'; input.name = 'answer'; input.value = String(i);
      input.addEventListener('change', function () { $('#checkBtn').disabled = false; });
      label.appendChild(input); label.appendChild(el('span', null, c.text)); box.appendChild(label);
    });
    $('#feedback').hidden = true;
    $('#checkBtn').hidden = false; $('#checkBtn').disabled = true;
    $('#nextBtn').hidden = true;
    $('#nextBtn').textContent = stepIndex === current.steps.length - 1 ? 'See results' : 'Next step';
    var first = box.querySelector('input'); if (first) first.focus({ preventScroll: true });
  }

  function check() {
    var chosen = document.querySelector('input[name=answer]:checked'); if (!chosen || checked) return;
    checked = true;
    var step = current.steps[stepIndex], idx = Number(chosen.value), picked = step.choices[idx];
    var correctIdx = step.choices.findIndex(function (c) { return c.correct; });
    answers.push({ step: step.title, picked: picked.text, correct: step.choices[correctIdx].text, ok: !!picked.correct });
    var labels = document.querySelectorAll('#choices .choice');
    labels.forEach(function (l, i) { l.querySelector('input').disabled = true; if (i === correctIdx) l.classList.add('is-correct'); else if (i === idx) l.classList.add('is-wrong'); });
    var fb = $('#feedback'); fb.hidden = false; fb.className = 'callout ' + (picked.correct ? 'callout-ok' : 'callout-warn');
    fb.innerHTML = '';
    fb.appendChild(el('strong', null, picked.correct ? 'Correct' : 'Not quite'));
    fb.appendChild(document.createTextNode(picked.feedback));
    if (!picked.correct) fb.appendChild(el('p', null, 'Best answer: ' + step.choices[correctIdx].text));
    fb.appendChild(el('p', 'muted', 'Source: ' + current.source));
    $('#checkBtn').hidden = true; $('#nextBtn').hidden = false; $('#nextBtn').focus();
  }

  function next() {
    if (stepIndex < current.steps.length - 1) { stepIndex++; renderStep(); return; }
    var score = answers.filter(function (a) { return a.ok; }).length, total = current.steps.length;
    var pct = Math.round(score / total * 100);
    $('#scoreValue').textContent = score + ' / ' + total;
    $('#scoreText').textContent = pct === 100 ? 'Excellent reasoning on every step.' : pct >= 60 ? 'Good work. Review the steps you missed below.' : 'Review the explanations below and try the case again.';
    $('#summaryTitle').textContent = current.title;
    var body = $('#reviewBody'); body.innerHTML = '';
    answers.forEach(function (a) {
      var tr = document.createElement('tr');
      [a.step, a.picked, a.ok ? 'Correct' : a.correct].forEach(function (t, i) {
        var td = document.createElement('td');
        if (i === 2) { var tag = el('span', 'tag ' + (a.ok ? 'tag-low' : 'tag-high'), a.ok ? 'Correct' : 'Best answer'); td.appendChild(tag); if (!a.ok) td.appendChild(el('div', null, t)); }
        else td.textContent = t;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    show('#summaryView');
  }

  $('#checkBtn').addEventListener('click', check);
  $('#nextBtn').addEventListener('click', next);
  $('#retryBtn').addEventListener('click', function () { start(current); });
  $('#libraryBtn').addEventListener('click', function () { show('#libraryView'); });
  $('#quitBtn').addEventListener('click', function () { show('#libraryView'); });

  fetch('data/practice-cases.json').then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
    cases = d.cases; renderChips(); renderLibrary();
  }).catch(function () { $('#caseGrid').innerHTML = '<p class="callout callout-danger"><strong>Could not load the cases.</strong>Open this site through the Unify Medic server (npm start) and refresh.</p>'; });
})();
