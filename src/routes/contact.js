const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { validate } = require('../middleware/validate');

const contactSchema = z.object({
  name: z.string().trim().min(1).max(120).regex(/^[\p{L}\p{M} .'-]+$/u),
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  category: z.enum(['general', 'privacy', 'accessibility', 'wrong-answer', 'safety']),
  message: z.string()
    .trim()
    .min(20)
    .max(3000)
    .transform((message) => Array.from(message)
      .filter((character) => {
        const codePoint = character.codePointAt(0);
        return codePoint > 0x1f && codePoint !== 0x7f;
      })
      .join(''))
    .pipe(z.string().min(20).max(3000)),
  noPatientData: z.literal(true),
  website: z.string().max(0).optional().default('')
}).strict();

const contactLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createContactRouter({ contactService }) {
  const router = express.Router();

  router.post('/', contactLimit, validate(contactSchema), async (req, res) => {
    if (!contactService || typeof contactService.sendContactMessage !== 'function') {
      return res.status(503).json({ error: 'The contact form is temporarily unavailable.' });
    }

    await contactService.sendContactMessage(req.validatedBody);
    return res.status(202).json({
      message: 'Your message has been sent. Do not send patient-identifying information.'
    });
  });

  return router;
}

module.exports = { createContactRouter };
