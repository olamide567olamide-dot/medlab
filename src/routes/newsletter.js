const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { validate } = require('../middleware/validate');
const { createToken, hashToken } = require('../services/auth/crypto');

const subscribeSchema = z.object({
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  consent: z.literal(true),
  website: z.string().max(0).optional().default('')
}).strict();

const confirmSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i)
}).strict();

const subscribeLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

const confirmLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createNewsletterRouter({ repository, emailService }) {
  const router = express.Router();

  router.post('/subscribe', subscribeLimit, validate(subscribeSchema), async (req, res) => {
    if (!repository || typeof repository.requestSubscription !== 'function'
      || !emailService || typeof emailService.sendNewsletterConfirmation !== 'function') {
      return res.status(503).json({ error: 'Newsletter signup is temporarily unavailable.' });
    }

    const token = createToken();
    await repository.requestSubscription({
      email: req.validatedBody.email,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      consentVersion: 'newsletter-v1'
    });

    try {
      await emailService.sendNewsletterConfirmation(req.validatedBody.email, token);
    } catch (error) {
      console.error('Newsletter confirmation email delivery failed.', {
        code: error.code || 'UNKNOWN'
      });
      return res.status(503).json({ error: 'Newsletter signup is temporarily unavailable.' });
    }

    return res.status(202).json({
      message: 'If this address can be subscribed, a confirmation email has been sent.'
    });
  });

  router.post('/confirm', confirmLimit, validate(confirmSchema), async (req, res) => {
    if (!repository || typeof repository.confirmSubscription !== 'function') {
      return res.status(503).json({ error: 'Newsletter confirmation is temporarily unavailable.' });
    }

    const confirmed = await repository.confirmSubscription(hashToken(req.validatedBody.token));
    if (!confirmed) {
      return res.status(400).json({ error: 'This confirmation link is invalid or expired.' });
    }
    return res.json({ message: 'Your email is confirmed.' });
  });

  return router;
}

module.exports = { createNewsletterRouter };
