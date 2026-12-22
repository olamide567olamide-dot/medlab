const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { SESSION_COOKIE_NAME } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const consentSchema = z.object({
  anonymousId: z.string().uuid().optional(),
  analytics: z.boolean(),
  functional: z.boolean()
}).strict();

const consentLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createConsentRouter({ authService, consentRepository }) {
  const router = express.Router();

  router.post('/', consentLimit, validate(consentSchema), async (req, res) => {
    if (!consentRepository) {
      return res.status(503).json({ error: 'Consent storage is temporarily unavailable.' });
    }

    const token = req.cookies[SESSION_COOKIE_NAME];
    const user = token ? await authService.authenticate(token) : null;
    if (!user && !req.validatedBody.anonymousId) {
      return res.status(400).json({ error: 'A consent subject is required.' });
    }

    await consentRepository.savePreferences({
      userId: user?.id || null,
      anonymousId: user ? null : req.validatedBody.anonymousId
    }, {
      analytics: req.validatedBody.analytics,
      functional: req.validatedBody.functional
    });

    return res.json({ saved: true });
  });

  return router;
}

module.exports = { createConsentRouter };
