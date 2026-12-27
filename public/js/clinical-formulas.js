/* Clinical formulas: pure functions, no page code. Each one cites its source in a comment.
   Educational use only. Verify against current guidelines and local protocols before acting. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.UMFormulas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var round = function (n, d) { var f = Math.pow(10, d == null ? 1 : d); return Math.round(n * f) / f; };
  var num = function (v) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : null; };

  // BMI = kg / m^2. Categories: WHO adult cut-offs.
  function bmi(weightKg, heightCm) {
    var w = num(weightKg), h = num(heightCm);
    if (!w || !h || w <= 0 || h <= 0) return null;
    var value = w / Math.pow(h / 100, 2);
    var cat = value < 18.5 ? 'Underweight' : value < 25 ? 'Normal weight' : value < 30 ? 'Overweight' : 'Obese';
    return { value: round(value, 1), category: cat };
  }

  // Body surface area, Mosteller: sqrt(height cm x weight kg / 3600)
  function bsa(weightKg, heightCm) {
    var w = num(weightKg), h = num(heightCm);
    if (!w || !h || w <= 0 || h <= 0) return null;
    return { value: round(Math.sqrt(h * w / 3600), 2) };
  }

  // Glasgow Coma Scale: eye 1-4, verbal 1-5, motor 1-6. Total 3-15.
  function gcs(eye, verbal, motor) {
    var e = num(eye), v = num(verbal), m = num(motor);
    if (!(e >= 1 && e <= 4) || !(v >= 1 && v <= 5) || !(m >= 1 && m <= 6)) return null;
    var total = e + v + m;
    var severity = total >= 13 ? 'Mild (13 to 15)' : total >= 9 ? 'Moderate (9 to 12)' : 'Severe (8 or less)';
    return { total: total, severity: severity };
  }

  // qSOFA (Sepsis-3): respiratory rate >= 22, altered mentation (GCS < 15), systolic BP <= 100. Score >= 2 = higher risk.
  function qsofa(rr, sbp, alteredMentation) {
    var r = num(rr), s = num(sbp);
    if (r == null || s == null) return null;
    var points = (r >= 22 ? 1 : 0) + (s <= 100 ? 1 : 0) + (alteredMentation ? 1 : 0);
    return { score: points, highRisk: points >= 2 };
  }

  // CURB-65: Confusion, Urea > 7 mmol/L (BUN > 19 mg/dL), RR >= 30, BP (SBP < 90 or DBP <= 60), age >= 65.
  function curb65(o) {
    var age = num(o.age), rr = num(o.rr), sbp = num(o.sbp), dbp = num(o.dbp), urea = num(o.ureaMmol);
    if (age == null || rr == null || sbp == null || dbp == null || urea == null) return null;
    var score = (o.confusion ? 1 : 0) + (urea > 7 ? 1 : 0) + (rr >= 30 ? 1 : 0) + ((sbp < 90 || dbp <= 60) ? 1 : 0) + (age >= 65 ? 1 : 0);
    var band = score <= 1 ? 'Low risk: outpatient care may be suitable' : score === 2 ? 'Moderate risk: consider hospital assessment' : 'High risk: urgent hospital care, consider ICU if 4 or 5';
    return { score: score, band: band };
  }

  // eGFR, CKD-EPI 2021 (race-free). Creatinine in mg/dL.
  function egfr(scrMgDl, ageYears, sex) {
    var scr = num(scrMgDl), age = num(ageYears);
    if (!scr || scr <= 0 || age == null || age < 18 || (sex !== 'female' && sex !== 'male')) return null;
    var female = sex === 'female';
    var kappa = female ? 0.7 : 0.9, alpha = female ? -0.241 : -0.302;
    var ratio = scr / kappa;
    var value = 142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.2) * Math.pow(0.9938, age) * (female ? 1.012 : 1);
    var stage = value >= 90 ? 'G1 (90 or more)' : value >= 60 ? 'G2 (60 to 89)' : value >= 45 ? 'G3a (45 to 59)' : value >= 30 ? 'G3b (30 to 44)' : value >= 15 ? 'G4 (15 to 29)' : 'G5 (below 15)';
    return { value: round(value, 0), stage: stage };
  }

  // Anion gap = Na - (Cl + HCO3), all in mmol/L (potassium not included). Reference range varies by laboratory.
  function anionGap(na, cl, hco3) {
    var a = num(na), b = num(cl), c = num(hco3);
    if (a == null || b == null || c == null) return null;
    var value = a - (b + c);
    return { value: round(value, 0), note: value > 12 ? 'Above the usual 8 to 12 range: consider causes of a raised anion gap.' : value < 8 ? 'Below the usual 8 to 12 range: check low albumin and lab error.' : 'Within the usual 8 to 12 range (check your laboratory range).' };
  }

  // Corrected calcium. mg/dL and g/dL: Ca + 0.8 x (4.0 - albumin). mmol/L and g/L: Ca + 0.02 x (40 - albumin).
  function correctedCalcium(ca, albumin, system) {
    var c = num(ca), a = num(albumin);
    if (c == null || a == null) return null;
    if (system === 'si') return { value: round(c + 0.02 * (40 - a), 2), unit: 'mmol/L' };
    return { value: round(c + 0.8 * (4.0 - a), 1), unit: 'mg/dL' };
  }

  var CONVERSIONS = {
    glucose: { label: 'Glucose', a: 'mg/dL', b: 'mmol/L', toB: function (x) { return x / 18.016; }, toA: function (x) { return x * 18.016; } },
    creatinine: { label: 'Creatinine', a: 'mg/dL', b: 'µmol/L', toB: function (x) { return x * 88.4; }, toA: function (x) { return x / 88.4; } },
    cholesterol: { label: 'Cholesterol', a: 'mg/dL', b: 'mmol/L', toB: function (x) { return x / 38.67; }, toA: function (x) { return x * 38.67; } },
    calcium: { label: 'Calcium', a: 'mg/dL', b: 'mmol/L', toB: function (x) { return x / 4.008; }, toA: function (x) { return x * 4.008; } },
    haemoglobin: { label: 'Haemoglobin', a: 'g/dL', b: 'g/L', toB: function (x) { return x * 10; }, toA: function (x) { return x / 10; } },
    weight: { label: 'Weight', a: 'kg', b: 'lb', toB: function (x) { return x * 2.20462; }, toA: function (x) { return x / 2.20462; } },
    temperature: { label: 'Temperature', a: '°C', b: '°F', toB: function (x) { return x * 9 / 5 + 32; }, toA: function (x) { return (x - 32) * 5 / 9; } }
  };
  function convert(kind, value, direction) {
    var c = CONVERSIONS[kind], v = num(value);
    if (!c || v == null) return null;
    var out = direction === 'ba' ? c.toA(v) : c.toB(v);
    var abs = Math.abs(out);
    return { value: round(out, abs < 10 ? 2 : abs < 1000 ? 1 : 0), unit: direction === 'ba' ? c.a : c.b };
  }

  return { bmi: bmi, bsa: bsa, gcs: gcs, qsofa: qsofa, curb65: curb65, egfr: egfr, anionGap: anionGap, correctedCalcium: correctedCalcium, convert: convert, CONVERSIONS: CONVERSIONS };
});
