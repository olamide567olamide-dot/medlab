(function () {
  'use strict';
  function initializePwaInstall() {
    if (!document.querySelector('link[rel="manifest"][href="/manifest.webmanifest"]')) return;

    if ('serviceWorker' in navigator) {
      try {
        navigator.serviceWorker.register('/service-worker.js').catch(function (error) {
          console.warn('Service worker registration failed.', error);
        });
      } catch (error) {
        console.warn('Service worker registration failed.', error);
      }
    }

    var standalone = navigator.standalone === true
      || (typeof window.matchMedia === 'function'
        && window.matchMedia('(display-mode: standalone)').matches);
    if (standalone) return;

    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var control = document.createElement('div');
    control.className = 'pwa-install-control';
    var target = document.querySelector('main, [role="main"]') || document.body;
    var promptEvent = null;
    function show(element) {
      if (!control.isConnected) target.insertBefore(control, target.firstChild);
      if (!control.contains(element)) control.appendChild(element);
    }

    if (isIOS) {
      var hint = document.createElement('div');
      hint.className = 'pwa-install-hint';
      hint.setAttribute('role', 'status');
      hint.setAttribute('aria-live', 'polite');
      hint.appendChild(document.createTextNode('Tap Share, then Add to Home Screen.'));
      var dismiss = document.createElement('button');
      dismiss.className = 'pwa-install-dismiss';
      dismiss.type = 'button';
      dismiss.textContent = 'Dismiss';
      dismiss.setAttribute('aria-label', 'Dismiss Add to Home Screen instructions');
      dismiss.addEventListener('click', function () { control.remove(); });
      hint.appendChild(dismiss);
      show(hint);
      return;
    }

    var button = document.createElement('button');
    button.className = 'pwa-install-button';
    button.type = 'button';
    button.textContent = 'Install app';
    button.hidden = true;
    button.addEventListener('click', async function () {
      if (!promptEvent) return;
      var currentPrompt = promptEvent;
      promptEvent = null;
      button.disabled = true;
      try {
        await currentPrompt.prompt();
        var choice = await currentPrompt.userChoice;
        if (choice.outcome === 'accepted') control.remove();
        else button.hidden = true;
      } catch (error) {
        console.warn('App installation prompt failed.', error);
        button.hidden = true;
      } finally {
        button.disabled = false;
      }
    });
    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      promptEvent = event;
      button.hidden = false;
      show(button);
    });
    window.addEventListener('appinstalled', function () { control.remove(); });
  }

  initializePwaInstall();
  var cta = document.getElementById('navCta');
  if (!cta || !window.fetch) return;
  fetch('/v1/auth/me', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d && d.user) { cta.textContent = 'My profile'; cta.setAttribute('href', 'profile.html'); } })
    .catch(function () {});
})();
