(() => {
  const form = document.getElementById('loginForm');
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  const error = document.getElementById('apiError');
  const submit = document.getElementById('loginBtn');
  const totpGroup = document.getElementById('totpGroup');
  const totpCode = document.getElementById('totpCode');

  document.getElementById('togglePassword').addEventListener('click', (event) => {
    password.type = password.type === 'password' ? 'text' : 'password';
    event.currentTarget.textContent = password.type === 'password' ? 'Show' : 'Hide';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    error.classList.remove('show');
    submit.disabled = true;
    submit.textContent = 'Logging in...';

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.value,
          password: password.value,
          code: totpCode.value || undefined,
          remember: document.getElementById('remember').checked
        })
      });
      const result = await response.json();

      if (!response.ok) {
        if (result.mfaRequired) {
          totpGroup.hidden = false;
          totpCode.required = true;
          totpCode.focus();
        }
        throw new Error(result.error || 'Unable to log in. Check your credentials and verification status.');
      }

      window.location.replace('dashboard.html');
    } catch (requestError) {
      error.textContent = requestError.message || 'Unable to reach the server. Please try again.';
      error.classList.add('show');
      submit.disabled = false;
      submit.textContent = 'Login to Unify Medic';
    }
  });
})();
