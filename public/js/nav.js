(function () {
  'use strict';
  var cta = document.getElementById('navCta');
  if (!cta || !window.fetch) return;
  fetch('/v1/auth/me', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d && d.user) { cta.textContent = 'My profile'; cta.setAttribute('href', 'profile.html'); } })
    .catch(function () {});
})();
