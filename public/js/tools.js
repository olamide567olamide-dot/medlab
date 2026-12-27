(function () {
  'use strict';
  var F = window.UMFormulas;
  var $ = function (s) { return document.querySelector(s); };

  function value(form, name) { return form.elements[name].value; }
  function show(id, big, unit, note) {
    var box = $(id); box.hidden = false; box.className = 'result-box'; box.innerHTML = '';
    var v = document.createElement('div'); v.className = 'value'; v.textContent = big;
    if (unit) { var u = document.createElement('span'); u.className = 'unit'; u.textContent = unit; v.appendChild(u); }
    box.appendChild(v);
    (Array.isArray(note) ? note : [note]).forEach(function (n) { if (!n) return; var p = document.createElement('p'); p.style.marginTop = '.5rem'; p.textContent = n; box.appendChild(p); });
  }
  function fail(id, msg) { var box = $(id); box.hidden = false; box.className = 'callout callout-warn'; box.textContent = msg; }
  function bind(formId, resultId, fn) {
    var form = $(formId);
    form.addEventListener('submit', function (e) { e.preventDefault(); fn(form, resultId); });
    form.addEventListener('reset', function () { $(resultId).hidden = true; });
  }
  var toKg = function (v, u) { return u === 'lb' ? v / 2.20462 : v; };
  var toCm = function (v, u) { return u === 'in' ? v * 2.54 : v; };

  // tabs
  var tabs = document.querySelectorAll('.tab[role=tab]');
  function select(tab) {
    tabs.forEach(function (t) {
      var on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { select(t); });
    t.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; select(n); n.focus();
    });
  });
  select(tabs[0]);

  bind('#gcsForm', '#gcsResult', function (f, r) {
    var g = F.gcs(value(f, 'eye'), value(f, 'verbal'), value(f, 'motor'));
    g ? show(r, String(g.total), '/ 15', 'Severity: ' + g.severity) : fail(r, 'Choose a response for eye, verbal and motor.');
  });
  bind('#qsofaForm', '#qsofaResult', function (f, r) {
    var q = F.qsofa(value(f, 'rr'), value(f, 'sbp'), f.elements.mental.checked);
    q ? show(r, String(q.score), '/ 3', q.highRisk ? 'Score of 2 or more: higher risk of poor outcome. Assess urgently for sepsis.' : 'Score below 2. This does not rule out sepsis: use clinical judgment.') : fail(r, 'Enter respiratory rate and systolic blood pressure.');
  });
  bind('#curbForm', '#curbResult', function (f, r) {
    var u = parseFloat(value(f, 'urea')); if (value(f, 'ureaUnit') === 'bun') u = u * 0.357;
    var c = F.curb65({ age: value(f, 'age'), rr: value(f, 'rr'), sbp: value(f, 'sbp'), dbp: value(f, 'dbp'), ureaMmol: u, confusion: f.elements.confusion.checked });
    c ? show(r, String(c.score), '/ 5', c.band) : fail(r, 'Fill in age, respiratory rate, blood pressure and urea.');
  });
  bind('#bmiForm', '#bmiResult', function (f, r) {
    var w = toKg(parseFloat(value(f, 'weight')), value(f, 'wu')), h = toCm(parseFloat(value(f, 'height')), value(f, 'hu'));
    var b = F.bmi(w, h), s = F.bsa(w, h);
    b ? show(r, String(b.value), 'kg/m²', ['Category (WHO adult cut-offs): ' + b.category, 'Body surface area (Mosteller): ' + s.value + ' m²', 'Adult categories only. Children need age and sex centiles.']) : fail(r, 'Enter a weight and a height above zero.');
  });
  bind('#egfrForm', '#egfrResult', function (f, r) {
    var cr = parseFloat(value(f, 'scr')); if (value(f, 'scrUnit') === 'umol') cr = cr / 88.4;
    var e = F.egfr(cr, value(f, 'age'), value(f, 'sex'));
    e ? show(r, String(e.value), 'mL/min/1.73 m²', ['CKD stage by eGFR: ' + e.stage, 'CKD-EPI 2021 equation, adults only. Staging also needs albuminuria and a result persisting over 3 months.']) : fail(r, 'Enter creatinine, an age of 18 or more, and choose a sex.');
  });
  bind('#gapForm', '#gapResult', function (f, r) {
    var g = F.anionGap(value(f, 'na'), value(f, 'cl'), value(f, 'hco3'));
    g ? show(r, String(g.value), 'mmol/L', g.note) : fail(r, 'Enter sodium, chloride and bicarbonate.');
  });
  bind('#calciumForm', '#calciumResult', function (f, r) {
    var c = F.correctedCalcium(value(f, 'ca'), value(f, 'alb'), value(f, 'system'));
    c ? show(r, String(c.value), c.unit, 'Corrected for albumin. Ionised calcium is more reliable when albumin is abnormal.') : fail(r, 'Enter calcium and albumin.');
  });
  var CAL_LABELS = { conv: ['mg/dL', 'g/dL'], si: ['mmol/L', 'g/L'] };
  $('#calciumForm').elements.system.addEventListener('change', function (e) {
    var l = CAL_LABELS[e.target.value]; $('#caUnit').textContent = l[0]; $('#albUnit').textContent = l[1];
  });

  // converter
  var kindSel = $('#convForm').elements.kind;
  Object.keys(F.CONVERSIONS).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = F.CONVERSIONS[k].label; kindSel.appendChild(o); });
  function dirLabels() {
    var c = F.CONVERSIONS[kindSel.value], d = $('#convForm').elements.dir;
    d.options[0].textContent = c.a + ' to ' + c.b; d.options[1].textContent = c.b + ' to ' + c.a;
  }
  kindSel.addEventListener('change', dirLabels); dirLabels();
  bind('#convForm', '#convResult', function (f, r) {
    var c = F.convert(value(f, 'kind'), value(f, 'value'), value(f, 'dir'));
    c ? show(r, String(c.value), c.unit) : fail(r, 'Enter a number to convert.');
  });
})();
