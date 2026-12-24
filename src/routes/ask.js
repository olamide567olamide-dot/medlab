const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');
const {
  caseInputSchema,
  containsPotentialIdentifier
} = require('../services/cases/caseSchema');

const requestSchema = z.object({
  question: z.string().trim().min(4).max(3000),
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/).default('en'),
  caseData: z.record(z.string(), z.unknown())
}).strict();

const askLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createAskRouter({ authService, aiService, db }) {
  const router = express.Router();
  router.use(requireAuth(authService));

  router.post('/', askLimit, async (req, res, next) => {
    const request = requestSchema.safeParse(req.body);
    if (!request.success) {
      return res.status(400).json({ error: 'Request data is invalid.' });
    }
    if (containsPotentialIdentifier(request.data)) {
      return res.status(422).json({
        error: 'Possible identifying information was detected. Remove it before continuing.',
        code: 'POTENTIAL_IDENTIFIER'
      });
    }
    const parsedCase = caseInputSchema.safeParse(request.data.caseData);
    if (!parsedCase.success) {
      return res.status(400).json({ error: 'Case data is invalid.' });
    }
    if (!aiService) {
      return res.status(503).json({ error: 'The AI service is not configured.' });
    }

    try {
      const profile = typeof authService.getProfile === 'function'
        ? await authService.getProfile(req.auth.id)
        : {};
      const region = profile.region || profile.country || null;
      const result = await aiService.askClinicalAI({
        ...request.data,
        role: req.auth.role,
        userId: req.auth.id,
        region,
        caseData: parsedCase.data
      });
      if (db) {
        await db.query(
          `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
           VALUES ($1, 'sensitive_data_access', 'ai_session', $2, '{"operation":"clinical_reasoning"}'::jsonb)`,
          [req.auth.id, result.sessionId]
        );
      }
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createAskRouter };
