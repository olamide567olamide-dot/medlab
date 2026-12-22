(() => {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  history.replaceState(null, '', window.location.pathname);
  const form = document.getElementById('resetForm');
  const password = document.getElementById('newPassword');
  const confirmation = document.getElementById('confirmPassword');
  const apiError = document.getElementById('apiError');
  const button = document.getElementById('resetBtn');
  const success = document.getElementById('successMessage');

  const validPassword = (value) => value.length >= 8
    && /[a-z]/.test(value)
    && /[A-Z]/.test(value)
    && /\d/.test(value)
    && new TextEncoder().encode(value).length <= 72;

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    apiError.textContent = 'This reset link is invalid or missing. Please request a new one.';
    apiError.classList.add('show');
    button.disabled = true;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    apiError.classList.remove('show');
    success.classList.remove('show');

    if (!validPassword(password.value)) {
      apiError.textContent = 'Use at least 8 characters with uppercase, lowercase, and a number (maximum 72 UTF-8 bytes).';
      apiError.classList.add('show');
      password.focus();
      return;
    }
    if (password.value !== confirmation.value) {
      apiError.textContent = 'The passwords do not match.';
      apiError.classList.add('show');
      confirmation.focus();
      return;
    }

    button.disabled = true;
    button.textContent = 'Resetting...';
    try {
      const response = await fetch('/api/auth/password/reset', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: password.value })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Unable to reset your password.');
      }
      form.reset();
      success.textContent = result.message;
      success.classList.add('show');
      button.textContent = 'Password reset';
    } catch (requestError) {
      apiError.textContent = requestError.message || 'Unable to reach the server. Please try again.';
      apiError.classList.add('show');
      button.disabled = false;
      button.textContent = 'Reset password';
    }
  });
})();
