(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var form = $('#caseForm');
  var panels = [].slice.call(document.querySelectorAll('[data-step]'));
  var NAMES = ['Complaint', 'History', 'Vitals', 'Examination', 'Context', 'Review'];
  var KEY = 'um_case_draft';
  var step = 0;

  var PATTERNS = [
    [/[^\s@]+@[^\s@]+\.[^\s@]+/, 'an email address'],
    [/(?:\+?\d[\d\s().-]{7,}\d)/, 'a phone or ID number'],
    [/\b\d{9,}\b/, 'a long ID number'],
    [/\b(?:0?[1-9]|[12]\d|3[01])[\/.-](?:0?[1-9]|1[0-2])[\/.-](?:19|20)?\d{2}\b/, 'a full date (possible date of birth)'],
    [/\b(?:Mr|Mrs|Ms|Miss|Master|Dr)\.?\s+[A-Z][a-z]{2,}/, 'a person name'],
    [/\b(?:patient name|name is|named)\b/i, 'a name'],
    [/\b\d{1,5}\s+[A-Za-z]+\s+(?:street|st|road|rd|avenue|ave|lane|close|drive)\b/i, 'a street address']
  ];
  function findIdentifiers(text) {
    var found = [];
    PATTERNS.forEach(function (p) { if (p[0].test(text) && found.indexOf(p[1]) < 0) found.push(p[1]); });
    return found;
  }
  function scan() {
    var blocked = false;
    form.querySelectorAll('textarea, input[type=text]').forEach(function (f) {
      var warn = form.querySelector('[data-warn-for="' + f.name + '"]'); if (!warn) return;
      var found = findIdentifiers(f.value);
      warn.hidden = !found.length;
      if (found.length) { warn.textContent = 'This looks like it contains ' + found.join(', ') + '. Remove it: do not enter anything that could identify a patient.'; blocked = true; }
    });
    return blocked;
  }

  function stepper() {
    var s = $('#stepper'); s.innerHTML = '';
    NAMES.forEach(function (n, i) { var li = document.createElement('li'); li.className = 'step' + (i < step ? ' is-done' : i === step ? ' is-active' : ''); li.textContent = n; s.appendChild(li); });
    $('#progressBar').style.width = Math.round(step / (NAMES.length - 1) * 100) + '%';
  }
  function go(n) {
    step = Math.max(0, Math.min(n, NAMES.length - 1));
    panels.forEach(function (p, i) { p.hidden = i !== step; });
    $('#backBtn').hidden = step === 0; $('#nextBtn').hidden = step === NAMES.length - 1;
    if (step === NAMES.length - 1) review();
    stepper(); save();
    var h = panels[step].querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    window.scrollTo({ top: 0 });
  }

  var RANGES = { temp: [30, 45, '°C'], hr: [20, 300, '/min'], rr: [4, 80, '/min'], sbp: [30, 300, 'mmHg'], dbp: [10, 200, 'mmHg'], spo2: [50, 100, '%'], weight: [0.3, 400, 'kg'], height: [20, 250, 'cm'] };
  function metric() {
    var f = form.elements, v = {};
    var n = function (name) { var x = parseFloat(f[name].value); return isFinite(x) ? x : null; };
    v.temp = n('temp'); if (v.temp != null && f.tempUnit.value === 'f') v.temp = (v.temp - 32) * 5 / 9;
    v.weight = n('weight'); if (v.weight != null && f.weightUnit.value === 'lb') v.weight = v.weight / 2.20462;
    v.height = n('height'); if (v.height != null && f.heightUnit.value === 'in') v.height = v.height * 2.54;
    ['hr', 'rr', 'sbp', 'dbp', 'spo2'].forEach(function (k) { v[k] = n(k); });
    return v;
  }
  function validate(which) {
    var errors = {}, f = form.elements;
    if (which === 0 && !f.complaint.value.trim()) errors.complaint = 'Describe the presenting complaint.';
    if (which === 2) {
      var m = metric();
      Object.keys(RANGES).forEach(function (k) {
        if (m[k] != null && (m[k] < RANGES[k][0] || m[k] > RANGES[k][1])) errors[k] = 'Check this value (expected ' + RANGES[k][0] + ' to ' + RANGES[k][1] + ' ' + RANGES[k][2] + ').';
      });
    }
    if (which === 4) { if (!f.ageBand.value) errors.ageBand = 'Choose an age band.'; if (!f.sex.value) errors.sex = 'Choose a sex.'; }
    form.querySelectorAll('.field-error').forEach(function (e) { e.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); });
    var first = null;
    Object.keys(errors).forEach(function (k) {
      var msg = form.querySelector('[data-error-for="' + k + '"]'); if (msg) msg.textContent = errors[k];
      if (f[k]) { f[k].setAttribute('aria-invalid', 'true'); first = first || f[k]; }
    });
    if (first) first.focus();
    return !Object.keys(errors).length;
  }

  var LABELS = { complaint: 'Presenting complaint', duration: 'Duration', setting: 'Setting', history: 'History of the present illness', pmh: 'Past medical history', medicines: 'Current medicines', allergies: 'Allergies', exam: 'Examination', tests: 'Investigations', ageBand: 'Age band', sex: 'Sex', pregnancy: 'Pregnancy' };
  function summary() {
    var f = form.elements, m = metric(), out = [];
    Object.keys(LABELS).forEach(function (k) {
      var el = f[k];
      var v = el.tagName === 'SELECT' ? (el.value ? el.options[el.selectedIndex].textContent : '') : el.value.trim();
      if (v) out.push([LABELS[k], v]);
    });
    var vit = [];
    if (m.temp != null) vit.push('Temp ' + m.temp.toFixed(1) + ' °C');
    if (m.hr != null) vit.push('HR ' + m.hr + '/min');
    if (m.rr != null) vit.push('RR ' + m.rr + '/min');
    if (m.sbp != null || m.dbp != null) vit.push('BP ' + (m.sbp != null ? m.sbp : '?') + '/' + (m.dbp != null ? m.dbp : '?') + ' mmHg');
    if (m.spo2 != null) vit.push('SpO2 ' + m.spo2 + '%');
    if (m.weight != null) vit.push('Weight ' + m.weight.toFixed(1) + ' kg');
    if (m.height != null) vit.push('Height ' + Math.round(m.height) + ' cm');
    if (vit.length) out.splice(4, 0, ['Vital signs', vit.join(', ')]);
    return out;
  }
  function review() {
    var dl = $('#reviewList'); dl.innerHTML = '';
    var items = summary();
    items.forEach(function (it) {
      var row = document.createElement('div'); row.style.cssText = 'padding:.75rem 0;border-top:1px solid var(--line)';
      var dt = document.createElement('dt'); dt.textContent = it[0]; dt.style.fontWeight = '600';
      var dd = document.createElement('dd'); dd.textContent = it[1]; dd.style.whiteSpace = 'pre-wrap';
      row.appendChild(dt); row.appendChild(dd); dl.appendChild(row);
    });
    $('#reviewEmpty').hidden = items.length > 0;
  }

  function save() {
    try {
      var data = {}; [].forEach.call(form.elements, function (e) { if (e.name) data[e.name] = e.value; });
      localStorage.setItem(KEY, JSON.stringify({ step: step, data: data, at: Date.now() }));
    } catch (e) {}
  }
  function restore() {
    try {
      var raw = localStorage.getItem(KEY); if (!raw) return false;
      var d = JSON.parse(raw); if (!d || !d.data) return false;
      Object.keys(d.data).forEach(function (k) { if (form.elements[k]) form.elements[k].value = d.data[k]; });
      return d.step || 0;
    } catch (e) { return false; }
  }

  $('#nextBtn').addEventListener('click', function () { if (scan() || !validate(step)) return; go(step + 1); });
  $('#backBtn').addEventListener('click', function () { go(step - 1); });
  form.addEventListener('input', function () { scan(); save(); });
  form.addEventListener('submit', function (e) { e.preventDefault(); });
  $('#clearBtn').addEventListener('click', function () { try { localStorage.removeItem(KEY); } catch (e) {} form.reset(); $('#draftNote').hidden = true; go(0); });
  $('#copyBtn').addEventListener('click', function () {
    var text = summary().map(function (i) { return i[0] + ': ' + i[1]; }).join('\n');
    var done = function () { $('#copyNote').hidden = false; setTimeout(function () { $('#copyNote').hidden = true; }, 2500); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done); else done();
  });
  $('#continueBtn').addEventListener('click', function () {
    if (scan() || !validate(0) || !validate(4)) { go(scan() ? step : (!form.elements.complaint.value.trim() ? 0 : 4)); return; }
    try { sessionStorage.setItem('um_case_summary', JSON.stringify(summary())); } catch (e) {}
    location.href = 'reasoning.html';
  });

  var r = restore();
  if (r !== false) { $('#draftNote').hidden = false; go(Math.min(r, NAMES.length - 2)); } else go(0);
})();
