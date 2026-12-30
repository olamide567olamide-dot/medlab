(() => {
  const consentStorageKey = 'unify-medic-cookie-consent';
  const anonymousIdStorageKey = 'unify-medic-consent-subject';
  const policyVersion = 'cookies-v1';
  const englishFallback = {
    common: {
      cookieSettings: 'Cookie settings',
      disclaimerTitle: 'Medical decision-support disclaimer',
      shortDisclaimerLead: 'Educational decision support.',
      shortDisclaimer: 'Not a substitute for professional judgment. Never use for emergencies.'
    },
    consent: {
      title: 'Privacy and cookie choices',
      summary: 'Essential storage keeps the site and security features working. Optional features stay off unless you choose them. Your choice is saved in our consent records.',
      essentialTitle: 'Essential',
      essentialDescription: 'Required for security and remembering your consent. Always on.',
      analyticsTitle: 'Analytics',
      analyticsDescription: 'Optional measurement scripts. None are enabled by default.',
      functionalTitle: 'Optional external features',
      functionalDescription: 'Allows optional features such as PDF export, icon fonts and external-source lookups. A lookup can send your search terms to the selected provider.',
      acceptAll: 'Accept all',
      rejectOptional: 'Essential only',
      customize: 'Choose settings',
      save: 'Save choices',
      cancel: 'Cancel',
      dialogTitle: 'Choose optional settings',
      launcher: 'Cookie settings',
      saveError: 'Your choice could not be saved. Check your connection and try again. Optional features remain off.',
      preferenceLoadError: 'Saved consent preferences could not be loaded. Optional features remain off until you choose.',
      saved: 'Your choice has been saved.',
      close: 'Close'
    }
  };

  let messages = englishFallback;
  let locale = 'en';
  let preferences = null;

  function getMessage(key) {
    const translated = key.split('.').reduce((value, part) => value && value[part], messages);
    const fallback = key.split('.').reduce((value, part) => value && value[part], englishFallback);
    return translated || fallback || key;
  }

  function translatePage() {
    document.querySelectorAll('[data-i18n]').forEach((element) => {
      const message = getMessage(element.dataset.i18n);
      if (message !== element.dataset.i18n) {
        if (element.children.length === 0) {
          element.textContent = message;
        } else {
          const textNode = [...element.childNodes]
            .find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
          if (textNode) textNode.textContent = message;
        }
      }
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
      const message = getMessage(element.dataset.i18nPlaceholder);
      if (message !== element.dataset.i18nPlaceholder) {
        element.setAttribute('placeholder', message);
      }
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
      const message = getMessage(element.dataset.i18nAriaLabel);
      if (message !== element.dataset.i18nAriaLabel) {
        element.setAttribute('aria-label', message);
      }
    });
    document.querySelectorAll('[data-i18n-content]').forEach((element) => {
      const message = getMessage(element.dataset.i18nContent);
      if (message !== element.dataset.i18nContent) {
        element.setAttribute('content', message);
      }
    });
    const title = document.querySelector('title[data-i18n]');
    if (title) title.textContent = getMessage(title.dataset.i18n);
  }

  function translateConsentUi() {
    bannerTitle.textContent = getMessage('consent.title');
    bannerSummary.textContent = getMessage('consent.summary');
    acceptAllButton.textContent = getMessage('consent.acceptAll');
    essentialButton.textContent = getMessage('consent.rejectOptional');
    customizeButton.textContent = getMessage('consent.customize');
    launcher.textContent = getMessage('consent.launcher');
    dialogTitle.textContent = getMessage('consent.dialogTitle');
    dialogSummary.textContent = getMessage('consent.summary');
    cancelButton.textContent = getMessage('consent.cancel');
    saveButton.textContent = getMessage('consent.save');
    const choiceLabels = [
      ['consent-essential', 'consent.essentialTitle', 'consent.essentialDescription'],
      ['consent-analytics', 'consent.analyticsTitle', 'consent.analyticsDescription'],
      ['consent-functional', 'consent.functionalTitle', 'consent.functionalDescription']
    ];
    choiceLabels.forEach(([id, titleKey, descriptionKey]) => {
      const label = document.querySelector(`label[for="${id}"]`);
      if (label) {
        label.querySelector('strong').textContent = getMessage(titleKey);
        label.querySelector('span').textContent = getMessage(descriptionKey);
      }
    });
  }

  function readStoredConsent() {
    try {
      const stored = JSON.parse(localStorage.getItem(consentStorageKey) || 'null');
      if (stored?.version !== policyVersion
        || typeof stored.analytics !== 'boolean'
        || typeof stored.functional !== 'boolean') {
        return null;
      }
      return { analytics: stored.analytics, functional: stored.functional };
    } catch {
      return null;
    }
  }

  function getAnonymousId() {
    try {
      const savedId = localStorage.getItem(anonymousIdStorageKey);
      if (savedId && /^[0-9a-f-]{36}$/i.test(savedId)) return savedId;
      const id = typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : [...crypto.getRandomValues(new Uint8Array(16))]
          .map((value, index) => {
            const byte = index === 6 ? (value & 0x0f) | 0x40
              : index === 8 ? (value & 0x3f) | 0x80 : value;
            return byte.toString(16).padStart(2, '0');
          })
          .join('')
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
      localStorage.setItem(anonymousIdStorageKey, id);
      return id;
    } catch {
      return null;
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function addChoice(container, id, label, description, checked, disabled) {
    const wrapper = createElement('div', 'site-consent-choice');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.checked = checked;
    input.disabled = Boolean(disabled);
    const text = document.createElement('label');
    text.htmlFor = id;
    const title = createElement('strong', '', label);
    const detail = createElement('span', '', description);
    text.append(title, detail);
    wrapper.append(input, text);
    container.append(wrapper);
    return input;
  }

  function activateAllowedScripts() {
    document.querySelectorAll('link[rel="stylesheet"][data-consent]').forEach((template) => {
      if (!preferences?.[template.dataset.consent] || template.dataset.loaded === 'true') return;
      template.href = template.dataset.href;
      template.media = 'all';
      template.dataset.loaded = 'true';
    });
    document.querySelectorAll('script[type="text/plain"][data-consent]').forEach((template) => {
      const category = template.dataset.consent;
      if (!preferences?.[category] || template.dataset.loaded === 'true') return;

      const script = document.createElement('script');
      if (template.dataset.src) script.src = template.dataset.src;
      if (template.integrity) script.integrity = template.integrity;
      if (template.crossOrigin) script.crossOrigin = template.crossOrigin;
      if (!template.dataset.src) script.textContent = template.textContent;
      template.dataset.loaded = 'true';
      template.after(script);
    });
  }

  function setPreferences(nextPreferences) {
    preferences = {
      essential: true,
      analytics: nextPreferences.analytics,
      functional: nextPreferences.functional
    };
    activateAllowedScripts();
    window.unifyConsent = Object.freeze({
      allows(category) {
        return category === 'essential' || Boolean(preferences[category]);
      },
      openSettings() {
        if (typeof dialog.showModal === 'function') dialog.showModal();
      }
    });
  }

  const banner = createElement('section', 'site-consent');
  banner.hidden = true;
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-labelledby', 'site-consent-title');
  const bannerTitle = createElement('h2', '', getMessage('consent.title'));
  bannerTitle.id = 'site-consent-title';
  const bannerSummary = createElement('p', '', getMessage('consent.summary'));
  const bannerError = createElement('p', 'site-consent-error');
  bannerError.setAttribute('role', 'status');
  bannerError.setAttribute('aria-live', 'polite');
  const actions = createElement('div', 'site-consent-actions');
  const acceptAllButton = createElement('button', '', getMessage('consent.acceptAll'));
  const essentialButton = createElement('button', 'secondary', getMessage('consent.rejectOptional'));
  const customizeButton = createElement('button', 'secondary', getMessage('consent.customize'));
  actions.append(acceptAllButton, essentialButton, customizeButton);
  banner.append(bannerTitle, bannerSummary, actions, bannerError);

  const launcher = createElement('button', 'site-consent-launcher', getMessage('consent.launcher'));
  launcher.type = 'button';
  launcher.hidden = true;
  launcher.setAttribute('aria-haspopup', 'dialog');

  const dialog = document.createElement('dialog');
  dialog.className = 'site-consent-dialog';
  dialog.setAttribute('aria-labelledby', 'site-consent-dialog-title');
  const dialogTitle = createElement('h2', '', getMessage('consent.dialogTitle'));
  dialogTitle.id = 'site-consent-dialog-title';
  const dialogSummary = createElement('p', '', getMessage('consent.summary'));
  const dialogError = createElement('p', 'site-consent-error');
  dialogError.setAttribute('role', 'status');
  dialogError.setAttribute('aria-live', 'polite');
  const choices = createElement('div');
  addChoice(
    choices,
    'consent-essential',
    getMessage('consent.essentialTitle'),
    getMessage('consent.essentialDescription'),
    true,
    true
  );
  const analyticsChoice = addChoice(
    choices,
    'consent-analytics',
    getMessage('consent.analyticsTitle'),
    getMessage('consent.analyticsDescription'),
    false,
    false
  );
  const functionalChoice = addChoice(
    choices,
    'consent-functional',
    getMessage('consent.functionalTitle'),
    getMessage('consent.functionalDescription'),
    false,
    false
  );
  const dialogActions = createElement('div', 'site-consent-dialog-actions');
  const cancelButton = createElement('button', 'secondary', getMessage('consent.cancel'));
  cancelButton.type = 'button';
  const saveButton = createElement('button', '', getMessage('consent.save'));
  saveButton.type = 'button';
  dialogActions.append(cancelButton, saveButton);
  dialog.append(dialogTitle, dialogSummary, choices, dialogActions, dialogError);

  async function saveConsent(nextPreferences) {
    bannerError.textContent = '';
    dialogError.textContent = '';
    const anonymousId = getAnonymousId();
    if (!anonymousId) {
      bannerError.textContent = getMessage('consent.saveError');
      dialogError.textContent = getMessage('consent.saveError');
      return false;
    }
    try {
      const response = await fetch('/api/consent', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ anonymousId, ...nextPreferences })
      });
      if (!response.ok) throw new Error('Consent storage failed.');
      localStorage.setItem(consentStorageKey, JSON.stringify({
        version: policyVersion,
        ...nextPreferences
      }));
      setPreferences(nextPreferences);
      banner.hidden = true;
      launcher.hidden = false;
      if (dialog.open) dialog.close();
      return true;
    } catch {
      bannerError.textContent = getMessage('consent.saveError');
      dialogError.textContent = getMessage('consent.saveError');
      return false;
    }
  }

  function openSettings() {
    analyticsChoice.checked = Boolean(preferences?.analytics);
    functionalChoice.checked = Boolean(preferences?.functional);
    dialogError.textContent = '';
    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  function ensureSkipLink() {
    if (document.querySelector('.site-skip-link')) return;
    const main = document.querySelector('main, [role="main"]');
    if (!main) return;
    if (!main.id) main.id = 'main-content';
    const link = createElement('a', 'site-skip-link', getMessage('common.skip'));
    link.href = `#${main.id}`;
    document.body.prepend(link);
  }

  acceptAllButton.addEventListener('click', () => (
    saveConsent({ analytics: true, functional: true })
  ));
  essentialButton.addEventListener('click', () => (
    saveConsent({ analytics: false, functional: false })
  ));
  customizeButton.addEventListener('click', openSettings);
  launcher.addEventListener('click', openSettings);
  cancelButton.addEventListener('click', () => dialog.close());
  saveButton.addEventListener('click', () => (
    saveConsent({
      analytics: analyticsChoice.checked,
      functional: functionalChoice.checked
    })
  ));

  document.addEventListener('click', (event) => {
    const link = event.target.closest('[data-open-cookie-settings]');
    if (link) {
      event.preventDefault();
      openSettings();
    }
  });

  async function initializeLanguage() {
    let availableLocales = ['en'];
    try {
      const localesResponse = await fetch('/i18n/locales.json');
      if (localesResponse.ok) {
        const locales = await localesResponse.json();
        if (Array.isArray(locales) && locales.includes('en')) {
          availableLocales = locales.filter((item) => /^[a-z]{2}(?:-[A-Z]{2})?$/.test(item));
        }
      }
    } catch {
      // The English content in the HTML remains available without the locale list.
    }

    let storedLocale = 'en';
    try {
      storedLocale = localStorage.getItem('unify-medic-language') || 'en';
    } catch {
      // Keep English if browser storage is unavailable.
    }
    locale = availableLocales.includes(storedLocale) ? storedLocale : 'en';

    try {
      let response = await fetch(`/locales/${encodeURIComponent(locale)}.json`);
      if (!response.ok) response = await fetch(`/i18n/${encodeURIComponent(locale)}.json`);
      if (!response.ok) throw new Error('Translation file unavailable.');
      messages = await response.json();
    } catch {
      messages = englishFallback;
      locale = 'en';
    }
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    const formatLocale = locale === 'ar' ? 'ar' : locale;
    window.unifyI18n = Object.freeze({
      t: getMessage,
      locale,
      formatDate(value, options) {
        return new Intl.DateTimeFormat(formatLocale, options).format(new Date(value));
      },
      formatNumber(value, options) {
        return new Intl.NumberFormat(formatLocale, options).format(value);
      },
      formatUnit(value, unit) {
        if (typeof Intl.NumberFormat.prototype.formatToParts === 'function'
          && typeof Intl.NumberFormat === 'function') {
          try {
            return new Intl.NumberFormat(formatLocale, { style: 'unit', unit }).format(value);
          } catch {
            return `${new Intl.NumberFormat(formatLocale).format(value)} ${unit}`;
          }
        }
        return `${new Intl.NumberFormat(formatLocale).format(value)} ${unit}`;
      }
    });
    ensureSkipLink();
    translatePage();
    translateConsentUi();

    const selectors = document.querySelectorAll('.site-language-select');
    selectors.forEach((selector) => {
      selector.replaceChildren();
      availableLocales.forEach((language) => {
        const option = document.createElement('option');
        option.value = language;
        const names = {
          en: 'common.english', fr: 'common.french', es: 'common.spanish',
          pt: 'common.portuguese', ar: 'common.arabic'
        };
        option.textContent = getMessage(names[language]) || language;
        selector.append(option);
      });
      selector.value = locale;
      selector.addEventListener('change', () => {
        try {
          localStorage.setItem('unify-medic-language', selector.value);
        } catch {
          document.documentElement.lang = 'en';
        }
        window.location.reload();
      });
    });
  }

  async function initializeGetStartedLinks() {
    const links = document.querySelectorAll('[data-get-started]');
    if (!links.length) return;

    let destination = 'signup.html';
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (response.ok) destination = 'dashboard.html';
    } catch {
      destination = 'signup.html';
    }
    links.forEach((link) => link.setAttribute('href', destination));
  }

  function initializeNewsletter() {
    const form = document.querySelector('#newsletter-form');
    if (!form) return;

    const status = document.querySelector('#newsletter-status');
    const confirmation = document.querySelector('#newsletter-confirmation');
    const confirmationButton = document.querySelector('#newsletter-confirm-button');
    const confirmationStatus = document.querySelector('#newsletter-confirmation-status');
    let confirmationToken = new URLSearchParams(window.location.search)
      .get('newsletterToken');

    if (confirmationToken) {
      confirmation.hidden = false;
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}#newsletter-confirmation`
      );
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      status.textContent = '';
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      try {
        const response = await fetch('/api/newsletter/subscribe', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: form.elements.email.value,
            consent: form.elements.consent.checked,
            website: form.elements.website.value
          })
        });
        if (response.status !== 202) throw new Error('Newsletter signup failed.');
        status.textContent = getMessage('landing.newsletterSuccess');
        form.reset();
      } catch {
        status.textContent = getMessage('landing.newsletterError');
      } finally {
        submitButton.disabled = false;
      }
    });

    confirmationButton.addEventListener('click', async () => {
      if (!confirmationToken) return;
      confirmationStatus.textContent = '';
      confirmationButton.disabled = true;
      try {
        const response = await fetch('/api/newsletter/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: confirmationToken })
        });
        if (response.status === 400) {
          confirmationStatus.textContent = getMessage('landing.confirmationInvalid');
          confirmationToken = null;
          confirmationButton.hidden = true;
          return;
        }
        if (!response.ok) throw new Error('Newsletter confirmation failed.');
        confirmationStatus.textContent = getMessage('landing.confirmationSuccess');
        confirmationToken = null;
        confirmationButton.hidden = true;
      } catch {
        confirmationStatus.textContent = getMessage('landing.confirmationError');
      } finally {
        confirmationButton.disabled = false;
      }
    });
  }

  function initializePwaInstall() {
    if (!document.querySelector('link[rel="manifest"][href="/manifest.webmanifest"]')) return;

    if ('serviceWorker' in navigator) {
      try {
        navigator.serviceWorker.register('/service-worker.js').catch((error) => {
          window.console.warn('Service worker registration failed.', error);
        });
      } catch (error) {
        window.console.warn('Service worker registration failed.', error);
      }
    }

    const standalone = navigator.standalone === true
      || (typeof window.matchMedia === 'function'
        && window.matchMedia('(display-mode: standalone)').matches);
    if (standalone) return;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const control = document.createElement('div');
    control.className = 'pwa-install-control';
    const target = document.querySelector('main, [role="main"]') || document.body;
    let promptEvent = null;

    function show(element) {
      if (!control.isConnected) target.insertBefore(control, target.firstChild);
      if (!control.contains(element)) control.append(element);
    }

    if (isIOS) {
      const hint = createElement('div', 'pwa-install-hint');
      hint.setAttribute('role', 'status');
      hint.setAttribute('aria-live', 'polite');
      hint.append(document.createTextNode('Tap Share, then Add to Home Screen.'));
      const dismiss = createElement('button', 'pwa-install-dismiss', 'Dismiss');
      dismiss.type = 'button';
      dismiss.setAttribute('aria-label', 'Dismiss Add to Home Screen instructions');
      dismiss.addEventListener('click', () => control.remove());
      hint.append(dismiss);
      show(hint);
      return;
    }

    const button = createElement('button', 'pwa-install-button', 'Install app');
    button.type = 'button';
    button.hidden = true;
    button.addEventListener('click', async () => {
      if (!promptEvent) return;
      const currentPrompt = promptEvent;
      promptEvent = null;
      button.disabled = true;
      try {
        await currentPrompt.prompt();
        const choice = await currentPrompt.userChoice;
        if (choice.outcome === 'accepted') control.remove();
        else button.hidden = true;
      } catch (error) {
        window.console.warn('App installation prompt failed.', error);
        button.hidden = true;
      } finally {
        button.disabled = false;
      }
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      promptEvent = event;
      button.hidden = false;
      show(button);
    });
    window.addEventListener('appinstalled', () => control.remove());
  }

  async function initialize() {
    initializePwaInstall();
    const lowDataKey = 'unify-medic-low-data';
    const lowData = document.createElement('button');
    lowData.type = 'button';
    lowData.className = 'low-data-toggle';
    lowData.setAttribute('aria-pressed', String(localStorage.getItem(lowDataKey) === 'true'));
    lowData.textContent = 'Text-only / low data';
    lowData.addEventListener('click', () => {
      const enabled = document.documentElement.dataset.lowData !== 'true';
      document.documentElement.dataset.lowData = String(enabled);
      lowData.setAttribute('aria-pressed', String(enabled));
      localStorage.setItem(lowDataKey, String(enabled));
    });
    if (localStorage.getItem(lowDataKey) === 'true') {
      document.documentElement.dataset.lowData = 'true';
    }
    document.body.append(lowData);
    document.body.append(banner, dialog, launcher);
    await initializeLanguage();
    await initializeGetStartedLinks();
    initializeNewsletter();
    let stored = readStoredConsent();
    try {
      const response = await fetch('/api/privacy/preferences', { credentials: 'same-origin' });
      if (response.ok) {
        const result = await response.json();
        if (result.preferences?.hasConsent) {
          stored = {
            analytics: Boolean(result.preferences.analytics),
            functional: Boolean(result.preferences.functional)
          };
          try {
            localStorage.setItem(consentStorageKey, JSON.stringify({
              version: policyVersion,
              ...stored
            }));
          } catch {
            bannerError.textContent = getMessage('consent.preferenceLoadError');
          }
        }
      } else if (response.status !== 401) {
        bannerError.textContent = getMessage('consent.preferenceLoadError');
      }
    } catch {
      bannerError.textContent = getMessage('consent.preferenceLoadError');
    }
    if (stored) {
      setPreferences(stored);
      launcher.hidden = false;
    } else {
      setPreferences({ analytics: false, functional: false });
      banner.hidden = false;
    }
  }

  initialize();
})();
