const nodemailer = require('nodemailer');

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function createEmailService(config) {
  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass
    }
  });

  async function send({ to, subject, text, html }) {
    await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject,
      text,
      html
    });
  }

  return {
    sendVerification(email, name, token) {
      const link = `${config.appBaseUrl}/verify-email.html?token=${encodeURIComponent(token)}`;
      const safeName = escapeHtml(name);
      return send({
        to: email,
        subject: 'Verify your Unify Medic email',
        text: `Hello ${name}, verify your email using this link: ${link}`,
        html: `<p>Hello ${safeName},</p><p><a href="${link}">Verify your email</a>. This link expires soon and can only be used once.</p>`
      });
    },
    sendPasswordReset(email, name, token) {
      const link = `${config.appBaseUrl}/reset-password.html?token=${encodeURIComponent(token)}`;
      const safeName = escapeHtml(name);
      return send({
        to: email,
        subject: 'Reset your Unify Medic password',
        text: `Hello ${name}, reset your password using this link: ${link}`,
        html: `<p>Hello ${safeName},</p><p><a href="${link}">Reset your password</a>. This link expires soon and can only be used once.</p><p>If you did not request this, ignore this email.</p>`
      });
    },
    sendGenericNotice(email, purpose) {
      const message = purpose === 'registration'
        ? 'If you requested a Unify Medic account, follow the verification email sent to this address.'
        : 'If an account exists for this address and a password reset was requested, a separate reset email will follow.';
      return send({
        to: email,
        subject: 'Unify Medic account request',
        text: message,
        html: `<p>${message}</p>`
      });
    },
    sendCommunityNotification(email, name, subject) {
      const safeName = escapeHtml(name || 'Member');
      return send({
        to: email,
        subject,
        text: `Hello ${name || 'Member'}, there is a new reply or mention in Unify Medic community.`,
        html: `<p>Hello ${safeName},</p><p>There is a new reply or mention in a Unify Medic community discussion.</p>`
      });
    },
    sendNewsletterConfirmation(email, token) {
      const link = `${config.appBaseUrl}/index.html?newsletterToken=${encodeURIComponent(token)}#newsletter-confirmation`;
      return send({
        to: email,
        subject: 'Confirm your Unify Medic newsletter signup',
        text: `Confirm your newsletter signup using this link: ${link}\nThis link expires in 24 hours. If you did not request this, ignore this email.`,
        html: `<p>Confirm your newsletter signup by <a href="${link}">reviewing and confirming your request</a>.</p><p>This link expires in 24 hours. If you did not request this, ignore this email.</p>`
      });
    },
    sendContactMessage({ name, email, category, message }) {
      const safeName = escapeHtml(name);
      const safeEmail = escapeHtml(email);
      const safeMessage = escapeHtml(message).replace(/\r\n?|\n/g, '<br>');
      return send({
        to: config.supportEmail,
        replyTo: { name, address: email },
        subject: 'Unify Medic contact form message',
        text: `Name: ${name}\nEmail: ${email}\nCategory: ${category}\n\n${message}`,
        html: `<h2>Contact form message</h2><p><strong>Name:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Category:</strong> ${escapeHtml(category)}</p><p>${safeMessage}</p>`
      });
    }
  };
}

module.exports = { createEmailService };
