(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  try {
    var raw = sessionStorage.getItem('um_case_summary');
    if (raw) {
      var items = JSON.parse(raw), dl = $('#caseSummary'); dl.innerHTML = '';
      items.forEach(function (it) {
        var row = document.createElement('div'); row.style.cssText = 'padding:.6rem 0;border-top:1px solid var(--line)';
        var dt = document.createElement('dt'); dt.textContent = it[0]; dt.style.fontWeight = '600';
        var dd = document.createElement('dd'); dd.textContent = it[1]; dd.style.whiteSpace = 'pre-wrap';
        row.appendChild(dt); row.appendChild(dd); dl.appendChild(row);
      });
      $('#summaryHeading').textContent = 'Your case';
    }
  } catch (e) {}
  $('#printBtn').addEventListener('click', function () { window.print(); });
  var up = $('#upBtn'), down = $('#downBtn'), thanks = $('#thanks'), report = $('#reportBox');
  function vote(btn, other, msg) { btn.setAttribute('aria-pressed', 'true'); other.setAttribute('aria-pressed', 'false'); thanks.hidden = false; thanks.textContent = msg; }
  up.addEventListener('click', function () { vote(up, down, 'Thanks. Feedback is not saved yet: it will be once the AI service is connected.'); });
  down.addEventListener('click', function () { vote(down, up, 'Thanks. Tell us what was wrong using the report button below.'); report.hidden = false; });
  $('#reportBtn').addEventListener('click', function () { report.hidden = !report.hidden; if (!report.hidden) $('#reportText').focus(); });
  $('#reportSend').addEventListener('click', function () { thanks.hidden = false; thanks.textContent = 'Report noted. It is not sent anywhere yet: the feedback service is not connected.'; report.hidden = true; });
})();
