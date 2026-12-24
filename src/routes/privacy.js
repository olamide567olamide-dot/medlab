const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const deletionSchema = z.object({ confirm: z.literal(true) }).strict();
const privacyLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createPrivacyRouter({ authService, privacyRepository }) {
  const router = express.Router();
  router.use(requireAuth(authService));
  router.use((req, res, next) => {
    if (!privacyRepository) {
      return res.status(503).json({ error: 'Privacy services are temporarily unavailable.' });
    }
    return next();
  });

  router.get('/preferences', async (req, res) => {
    res.json({ preferences: await privacyRepository.preferences(req.auth.id) });
  });

  router.get('/export', privacyLimit, async (req, res) => {
    const data = await privacyRepository.exportUserData(req.auth.id);
    if (!data) return res.status(404).json({ error: 'Account data was not found.' });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="unify-medic-data-export.json"');
    return res.json(data);
  });

  router.post('/deletion', privacyLimit, validate(deletionSchema), async (req, res) => {
    const deletion = await privacyRepository.requestDeletion(req.auth.id);
    if (!deletion) return res.status(404).json({ error: 'Account was not found.' });
    return res.status(202).json({
      message: 'Account deletion is scheduled. You can cancel it during the 30-day grace period.',
      ...deletion
    });
  });

  router.delete('/deletion', async (req, res) => {
    const cancelled = await privacyRepository.cancelDeletion(req.auth.id);
    if (!cancelled) {
      return res.status(404).json({ error: 'No pending account deletion was found.' });
    }
    return res.json({ cancelled: true });
  });

  return router;
}

module.exports = { createPrivacyRouter };
