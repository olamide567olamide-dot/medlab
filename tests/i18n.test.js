const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('requested locales and template are available', () => {
  const directory = path.join(__dirname, '..', 'public', 'locales');
  for (const locale of ['en', 'fr', 'es', 'pt', 'ar', 'template']) {
    const file = path.join(directory, `${locale}.json`);
    assert.ok(fs.existsSync(file), `${locale}.json exists`);
    const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(messages.common.language);
  }
});

test('non-English machine translations are marked for human review', () => {
  const directory = path.join(__dirname, '..', 'public', 'locales');
  for (const locale of ['fr', 'es', 'pt', 'ar']) {
    const messages = JSON.parse(fs.readFileSync(path.join(directory, `${locale}.json`), 'utf8'));
    assert.equal(messages._meta.machineTranslated, true);
    assert.ok(messages._meta.reviewRequiredMedicalTerms.includes('common.shortDisclaimer'));
  }
});

test('privacy settings have locale entries and a reviewable translation template', () => {
  const directory = path.join(__dirname, '..', 'public', 'locales');
  for (const locale of ['en', 'fr', 'es', 'pt', 'ar']) {
    const messages = JSON.parse(fs.readFileSync(path.join(directory, `${locale}.json`), 'utf8'));
    assert.ok(messages.privacy.heading);
    assert.ok(messages.privacy.deletionScheduled.includes('{date}'));
  }
  const template = JSON.parse(fs.readFileSync(path.join(directory, 'template.json'), 'utf8'));
  assert.match(template.privacy.heading, /^TODO:/);
});

test('landing-page copy has keys in every supported locale and the translation template', () => {
  const directory = path.join(__dirname, '..', 'public', 'locales');
  const source = JSON.parse(fs.readFileSync(path.join(directory, 'en.json'), 'utf8'));
  const expectedKeys = Object.keys(source.landing).sort();
  for (const locale of ['fr', 'es', 'pt', 'ar', 'template']) {
    const messages = JSON.parse(fs.readFileSync(path.join(directory, `${locale}.json`), 'utf8'));
    assert.deepEqual(Object.keys(messages.landing).sort(), expectedKeys, `${locale} landing keys match`);
  }
  for (const locale of ['fr', 'es', 'pt', 'ar']) {
    const metadata = JSON.parse(fs.readFileSync(path.join(directory, `${locale}.json`), 'utf8'))._meta;
    assert.ok(metadata.reviewRequiredMedicalTerms.includes('landing.limitsText'));
  }
});
