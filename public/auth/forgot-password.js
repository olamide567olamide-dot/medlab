(() => {
  const form = document.getElementById('forgotForm');
  const email = document.getElementById('email');
  const emailError = document.getElementById('emailError');
  const apiError = document.getElementById('apiError');
  const sendButton = document.getElementById('sendBtn');
  const success = document.getElementById('successMessage');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    emailError.classList.remove('show');
    apiError.classList.remove('show');
    success.classList.remove('show');
    sendButton.disabled = true;
    sendButton.textContent = 'Sending...';

    try {
      const response = await fetch('/api/auth/password/reset-request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.value })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Unable to request a password reset.');
      }
      success.textContent = result.message;
      success.classList.add('show');
      sendButton.textContent = 'Request sent';
    } catch (requestError) {
      apiError.textContent = requestError.message || 'Unable to reach the server. Please try again.';
      apiError.classList.add('show');
      sendButton.disabled = false;
      sendButton.textContent = 'Send reset link';
    }
  });
})();
