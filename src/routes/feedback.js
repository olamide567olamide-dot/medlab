const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');

const requestSchema = z.object({
  aiSessionId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(5)]).optional(),
  reason: z.string().trim().max(2000).optional().default(''),
  category: z.enum(['helpful', 'not_helpful', 'wrong_or_unsafe']).default('not_helpful')
}).strict().superRefine((data, context) => {
  if (data.category === 'wrong_or_unsafe' && data.reason.length < 5) {
    context.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'A reason is required when reporting an unsafe answer.'
    });
  }
});

const feedbackLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createFeedbackRouter({ authService, db }) {
  const router = express.Router();
  router.use(requireAuth(authService));

  router.post('/', feedbackLimit, async (req, res, next) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Feedback data is invalid.' });
    }
    if (!db) {
      return res.status(503).json({ error: 'Feedback storage is temporarily unavailable.' });
    }

    try {
      const session = await db.query(
        'SELECT id FROM ai_sessions WHERE id = $1 AND user_id = $2',
        [parsed.data.aiSessionId, req.auth.id]
      );
      if (!session.rows.length) {
        return res.status(404).json({ error: 'AI session not found.' });
      }
      await db.query(
        `INSERT INTO feedback (
           user_id, ai_session_id, rating, feedback_text, category
         )
         VALUES ($1, $2, $3, NULLIF($4, ''), $5)`,
        [
          req.auth.id,
          parsed.data.aiSessionId,
          parsed.data.rating || null,
          parsed.data.reason,
          parsed.data.category
        ]
      );
      return res.status(201).json({ feedback: 'received' });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createFeedbackRouter };
