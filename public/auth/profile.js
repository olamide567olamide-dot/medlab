(() => {
  const $ = (id) => document.getElementById(id);
  const profileForm = $('profileForm');
  const profileMessage = $('profileMessage');
  function showMessage(element, text, isError = false) {
    element.textContent = text;
    element.classList.toggle('error', isError);
  }

  async function api(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) {
      if (response.status === 401) location.replace('login.html');
      throw new Error(result.error || 'The request could not be completed.');
    }
    return result;
  }

  function fillProfile(profile) {
    $('name').value = profile.name || '';
    $('email').value = profile.email || '';
    $('discipline').value = profile.discipline || 'other';
    $('level').value = profile.level || 'student';
    $('country').value = (profile.country || '').trim();
    $('institution').value = profile.institution || '';
    $('language').value = profile.language || 'en';
    $('units').value = profile.units || 'metric';
    $('accountSummary').textContent = `${profile.email} · ${profile.role}`;
    $('totpStatus').textContent = profile.totp_enabled
      ? 'Two-factor authentication is enabled.'
      : 'Two-factor authentication is not enabled.';
    $('totpSetup').hidden = Boolean(profile.totp_enabled);
    $('verificationStatus').textContent = profile.verification_status
      ? `Current verification request: ${profile.verification_status}.`
      : 'No request submitted.';
  }

  async function loadAdminRequests() {
    const panel = $('adminPanel');
    const result = await api('/api/profile/admin/verification-requests');
    panel.hidden = false;
    const container = $('adminRequests');
    container.replaceChildren();

    if (!result.requests.length) {
      container.textContent = 'There are no pending requests.';
      return;
    }

    result.requests.forEach((request) => {
      const card = document.createElement('article');
      card.className = 'request';
      const details = document.createElement('div');
      const identity = document.createElement('p');
      identity.textContent = `${request.name} · ${request.email}`;
      const type = document.createElement('p');
      type.textContent = request.documentType === 'student_id' ? 'Student ID' : 'Professional licence';
      const number = document.createElement('p');
      number.textContent = request.identifier;
      const date = document.createElement('p');
      date.textContent = new Date(request.submittedAt).toLocaleString();
      details.append(identity, type, number, date);

      const actions = document.createElement('div');
      for (const status of ['approved', 'rejected']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary';
        button.textContent = status === 'approved' ? 'Approve' : 'Reject';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await api(`/api/profile/admin/verification-requests/${request.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ status })
            });
            card.remove();
          } catch (error) {
            showMessage($('adminMessage'), error.message, true);
            button.disabled = false;
          }
        });
        actions.append(button);
      }
      card.append(details, actions);
      container.append(card);
    });
  }

  async function initialize() {
    const { profile } = await api('/api/profile');
    fillProfile(profile);
    if (profile.role === 'admin') {
      await loadAdminRequests();
    }
  }

  profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    showMessage(profileMessage, '');
    try {
      const { profile } = await api('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('name').value,
          discipline: $('discipline').value,
          level: $('level').value,
          country: $('country').value,
          institution: $('institution').value,
          language: $('language').value,
          units: $('units').value
        })
      });
      fillProfile(profile);
      showMessage(profileMessage, 'Profile saved.');
    } catch (error) {
      showMessage(profileMessage, error.message, true);
    }
  });

  $('verificationForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    showMessage($('verificationMessage'), '');
    try {
      const result = await api('/api/profile/verification-requests', {
        method: 'POST',
        body: JSON.stringify({
          documentType: $('documentType').value,
          identifier: $('identifier').value
        })
      });
      $('identifier').value = '';
      $('verificationStatus').textContent = `Current verification request: ${result.request.status}.`;
      showMessage($('verificationMessage'), 'Request sent for admin review.');
    } catch (error) {
      showMessage($('verificationMessage'), error.message, true);
    }
  });

  $('totpSetup').addEventListener('click', async () => {
    try {
      const result = await api('/api/auth/totp/setup', { method: 'POST' });
      $('totpSecret').textContent = `Authenticator secret: ${result.secret}`;
      $('totpSetupArea').hidden = false;
      $('totpCode').focus();
    } catch (error) {
      showMessage($('totpMessage'), error.message, true);
    }
  });

  $('totpEnableForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const result = await api('/api/auth/totp/enable', {
        method: 'POST',
        body: JSON.stringify({ code: $('totpCode').value })
      });
      $('totpStatus').textContent = result.message;
      $('totpSetup').hidden = true;
      $('totpSetupArea').hidden = true;
    } catch (error) {
      showMessage($('totpMessage'), error.message, true);
    }
  });

  $('logoutButton').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      location.replace('login.html');
    }
  });

  initialize().catch((error) => {
    showMessage(profileMessage, error.message, true);
  });
})();
