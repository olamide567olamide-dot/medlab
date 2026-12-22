(() => {
  const form = document.querySelector('[data-contact-form]');
  if (!form) return;

  const status = document.getElementById('contact-status');
  const submitButton = form.querySelector('[type="submit"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    status.textContent = '';
    submitButton.disabled = true;
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.elements.name.value,
          email: form.elements.email.value,
          category: form.elements.category.value,
          message: form.elements.message.value,
          noPatientData: form.elements.noPatientData.checked
        })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'We could not send your message. Please try again later.');
      }
      status.textContent = result.message;
      form.reset();
    } catch (error) {
      status.textContent = error.message || 'We could not send your message. Please try again later.';
    } finally {
      submitButton.disabled = false;
    }
  });
})();
