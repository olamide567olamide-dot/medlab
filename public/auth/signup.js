(() => {
  const form = document.getElementById('signupForm');
  const password = document.getElementById('password');
  const confirmation = document.getElementById('confirmPassword');
  const strengthBar = document.getElementById('strengthBar');
  const error = document.getElementById('apiError');
  const success = document.getElementById('signupSuccess');
  const submit = document.getElementById('signupBtn');
  const terms = document.getElementById('terms');

  const strongPassword = (value) => value.length >= 8
    && /[a-z]/.test(value)
    && /[A-Z]/.test(value)
    && /\d/.test(value)
    && new TextEncoder().encode(value).length <= 72;

  const showError = (message) => {
    error.textContent = message;
    error.classList.add('show');
    success.classList.remove('show');
  };

  password.addEventListener('input', () => {
    const value = password.value;
    const strength = value.length < 8 ? 'weak'
      : strongPassword(value) && value.length >= 12 ? 'strong' : 'fair';
    strengthBar.className = `password-strength-bar ${value ? strength : ''}`;
  });

  document.getElementById('togglePassword').addEventListener('click', (event) => {
    password.type = password.type === 'password' ? 'text' : 'password';
    event.currentTarget.textContent = password.type === 'password' ? 'Show' : 'Hide';
  });

  document.getElementById('toggleConfirmPassword').addEventListener('click', (event) => {
    confirmation.type = confirmation.type === 'password' ? 'text' : 'password';
    event.currentTarget.textContent = confirmation.type === 'password' ? 'Show' : 'Hide';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.classList.remove('show');
    success.classList.remove('show');

    if (!strongPassword(password.value)) {
      showError('Use at least 8 characters with uppercase, lowercase, and a number (maximum 72 UTF-8 bytes).');
      password.focus();
      return;
    }
    if (password.value !== confirmation.value) {
      showError('The passwords do not match.');
      confirmation.focus();
      return;
    }
    if (!terms.checked) {
      showError('Agree to both the Terms and Privacy Policy to continue.');
      terms.focus();
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Creating account...';
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: document.getElementById('name').value,
          email: document.getElementById('email').value,
          password: password.value,
          discipline: document.getElementById('discipline').value,
          level: document.getElementById('level').value,
          country: document.getElementById('country').value,
          institution: document.getElementById('institution').value,
          language: document.getElementById('language').value,
          termsAccepted: terms.checked,
          privacyAccepted: terms.checked
        })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Unable to submit your registration.');
      }

      success.textContent = result.message;
      success.classList.add('show');
      form.reset();
      strengthBar.className = 'password-strength-bar';
      submit.textContent = 'Check your email';
    } catch (requestError) {
      showError(requestError.message || 'Unable to reach the server. Please try again.');
      submit.disabled = false;
      submit.textContent = 'Create Unify Medic account';
    }
  });
})();
