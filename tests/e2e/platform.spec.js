const { test, expect } = require('@playwright/test');

function syntheticCase(title) {
  return {
    title,
    discipline: 'medicine and surgery',
    template: 'medical',
    presentingComplaint: {
      complaint: 'Shortness of breath and cough in a simulated case',
      onset: 'Gradual',
      duration: '3 days',
      severity: 'moderate'
    },
    history: {
      currentSymptoms: 'Cough, fatigue',
      relevantNegatives: '',
      pastMedicalHistory: '',
      familyHistory: '',
      socialHistory: '',
      allergies: ''
    },
    vitals: {
      temperature: { value: 37, unit: 'C' },
      systolicBloodPressure: 120,
      diastolicBloodPressure: 80,
      pulseBpm: 75,
      respiratoryRate: 16,
      oxygenSaturation: 98,
      weight: { value: 70, unit: 'kg' }
    },
    examination: { summary: 'No acute distress', systems: '' },
    investigations: { labs: [], imaging: [] },
    medicines: [],
    context: {
      ageBand: '18_64_years',
      sex: 'not_specified',
      pregnancyStatus: 'not_specified',
      setting: 'outpatient',
      countryRegion: 'West Africa'
    },
    displayUnits: { temperature: 'C', weight: 'kg', glucose: 'mmol/L' },
    templateData: {}
  };
}

async function signUpAndLogin(page, email, { dismissConsent = true } = {}) {
  await page.goto('/signup.html');
  if (dismissConsent) {
    const consent = page.getByRole('region', { name: 'Privacy and cookie choices' });
    await expect(consent).toBeVisible();
    await consent.getByRole('button', { name: 'Essential only' }).click();
    await expect(consent).toBeHidden();
  }
  await page.locator('#name').fill('Synthetic Learner');
  await page.locator('#email').fill(email);
  await page.locator('#discipline').selectOption('medicine and surgery');
  await page.locator('#level').selectOption('student');
  await page.locator('#country').fill('NG');
  await page.locator('#institution').fill('Synthetic Test Institute');
  await page.locator('#language').fill('en');
  await page.locator('#password').fill('Clinical123');
  await page.locator('#confirmPassword').fill('Clinical123');
  await page.locator('#terms').check();
  await page.locator('#signupBtn').click();
  await expect(page.locator('#signupSuccess')).toContainText('If an account can be created');

  const message = await page.request.get(absoluteUrl(
    page,
    `/__test__/verification?email=${encodeURIComponent(email)}`
  ));
  expect(message.ok()).toBeTruthy();
  const { token } = await message.json();
  const verification = await page.request.post(absoluteUrl(page, '/api/auth/email/verify'), {
    data: { token }
  });
  expect(verification.ok()).toBeTruthy();

  await page.goto('/login.html');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill('Clinical123');
  await page.locator('#loginBtn').click();
  await expect(page).toHaveURL(/dashboard\.html$/);
}

function syntheticEmail() {
  return `learner-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`;
}

function absoluteUrl(page, pathname) {
  return new URL(pathname, page.url()).toString();
}

test('signup, login, create a case, request AI reasoning, and save the case', async ({ page }) => {
  await signUpAndLogin(page, syntheticEmail());
  await page.goto('/disease_diagnosis_app%20front%203a.html');
  await page.locator('.nav-button[data-page="assessmentPage"]').click();
  await expect(page.locator('#assessmentPage')).toBeVisible();
  await page.locator('#caseTitle').fill('Synthetic respiratory case');
  await page.locator('#complaint').fill('Cough and mild breathlessness for three days.');
  await page.locator('#complaintSeverity').selectOption('moderate');
  await page.locator('#saveCaseButton').click();
  await expect(page.locator('#caseSaveStatus')).toContainText(/saved/i);

  for (let step = 0; step < 6; step += 1) {
    await page.locator('#nextStepButton').click();
  }
  await page.locator('#countryRegion').fill('West Africa');
  await page.locator('#submitDiagnosisButton').click();
  await page.goto('/reasoning.html');

  await expect(page.locator('#caseSummary')).toContainText('Synthetic e2e educational reasoning');
  await expect(page.locator('#sourcesList')).toContainText('Synthetic e2e reference');
  await page.locator('#saveCase').click();
  await expect(page.locator('#actionStatus')).toContainText('Case saved to my cases.');
});

test('an authenticated user cannot read another user’s case', async ({ browser }) => {
  const ownerContext = await browser.newContext();
  const otherContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const otherPage = await otherContext.newPage();
  const ownerEmail = syntheticEmail();
  const otherEmail = syntheticEmail();
  try {
    await signUpAndLogin(ownerPage, ownerEmail);
    const created = await ownerPage.request.post(absoluteUrl(ownerPage, '/v1/cases'), {
      data: syntheticCase('Owner-only synthetic case')
    });
    expect(created.status()).toBe(201);
    const caseId = (await created.json()).case.id;

    await signUpAndLogin(otherPage, otherEmail);
    const hiddenCase = await otherPage.request.get(absoluteUrl(otherPage, `/v1/cases/${caseId}`));
    expect(hiddenCase.status()).toBe(404);
    const ownCases = await otherPage.request.get(absoluteUrl(otherPage, '/v1/cases'));
    expect((await ownCases.json()).cases).toHaveLength(0);
  } finally {
    await ownerContext.close();
    await otherContext.close();
  }
});

test('landing sections are usable and get-started links follow sign-in state', async ({ page }) => {
  await page.goto('/index.html');
  const consent = page.getByRole('region', { name: 'Privacy and cookie choices' });
  await expect(consent).toBeVisible();
  await consent.getByRole('button', { name: 'Essential only' }).click();
  await expect(consent).toBeHidden();

  const getStarted = page.locator('[data-get-started]').first();
  await expect(getStarted).toHaveAttribute('href', 'signup.html');
  await expect(page.locator('#how-it-works')).toBeVisible();
  await expect(page.locator('#trust-and-safety')).toContainText('Human oversight');
  await expect(page.locator('#institutions')).toContainText('Public health agencies');
  await expect(page.locator('#partners-sources')).toContainText('Placeholders only');
  await expect(page.locator('#newsletter-form')).toBeVisible();

  const questions = page.locator('.landing-faq details');
  await questions.nth(0).locator('summary').click();
  await expect(questions.nth(0)).toHaveJSProperty('open', true);
  await questions.nth(1).locator('summary').click();
  await expect(questions.nth(0)).toHaveJSProperty('open', false);
  await expect(questions.nth(1)).toHaveJSProperty('open', true);

  await signUpAndLogin(page, syntheticEmail(), { dismissConsent: false });
  await page.goto('/index.html');
  await expect(page.locator('[data-get-started]').first())
    .toHaveAttribute('href', 'dashboard.html');

  await page.route('**/api/newsletter/subscribe', (route) => route.fulfill({
    status: 202,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'If this address can be subscribed, a confirmation email has been sent.' })
  }));
  await page.locator('#newsletter-email').fill('reader@example.test');
  await page.locator('#newsletter-consent').check();
  await page.locator('#newsletter-form').getByRole('button', { name: 'Subscribe by email' }).click();
  await expect(page.locator('#newsletter-status'))
    .toContainText('Your address is not added until you confirm.');

  await page.route('**/api/newsletter/confirm', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'Your email is confirmed.' })
  }));
  await page.goto(`/index.html?newsletterToken=${'a'.repeat(64)}`);
  await expect(page.locator('#newsletter-confirmation')).toBeVisible();
  await page.locator('#newsletter-confirm-button').click();
  await expect(page.locator('#newsletter-confirmation-status'))
    .toHaveText('Your email is confirmed.');

  const languageSwitchers = page.locator('.site-language-select');
  await expect(languageSwitchers).toHaveCount(2);
  await languageSwitchers.first().selectOption('fr');
  await expect(page.locator('#how-it-works-title')).toHaveText('Comment ça marche');
});
