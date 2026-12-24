(function () {
  'use strict';
  const storageKey = 'unify-medic-language';
  const rtlLocales = new Set(['ar']);
  const supported = ['en', 'fr', 'es', 'pt', 'ar'];
  function nested(messages, key) {
    return key.split('.').reduce((value, part) => value && value[part], messages);
  }
  async function load(locale) {
    const selected = supported.includes(locale) ? locale : 'en';
    let response = await fetch(`/locales/${encodeURIComponent(selected)}.json`);
    if (!response.ok) response = await fetch(`/i18n/${encodeURIComponent(selected)}.json`);
    if (!response.ok) throw new Error('Translation file unavailable.');
    const messages = await response.json();
    document.documentElement.lang = selected;
    document.documentElement.dir = rtlLocales.has(selected) ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach((element) => {
      const text = nested(messages, element.dataset.i18n);
      if (typeof text === 'string') element.textContent = text;
    });
    window.unifyI18nLoader = Object.freeze({
      locale: selected,
      messages,
      t(key) { return nested(messages, key) || key; },
      formatDate(value, options) {
        return new Intl.DateTimeFormat(selected, options).format(new Date(value));
      },
      formatNumber(value, options) {
        return new Intl.NumberFormat(selected, options).format(value);
      }
    });
    document.dispatchEvent(new CustomEvent('unify:i18n-ready', { detail: { locale: selected } }));
  }
  let initial = 'en';
  try { initial = localStorage.getItem(storageKey) || 'en'; } catch {
    // Storage can be unavailable; English remains the safe default.
  }
  load(initial).catch(() => {
    load('en').catch(() => {
      // Keep the server-rendered English HTML as the final fallback.
    });
  });
})();
