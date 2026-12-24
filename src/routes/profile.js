const express = require('express');
const { z } = require('zod');
const { validate } = require('../middleware/validate');
const { requireAuth, requireRole } = require('../middleware/auth');

const disciplines = [
  'medicine and surgery',
  'nursing',
  'medical laboratory science',
  'public health',
  'pharmacy',
  'other'
];
const levels = [
  'student',
  'intern or resident',
  'practising professional',
  'educator',
  'researcher'
];
const profileSchema = z.object({
  name: z.string().trim().min(1).max(120).regex(/^[\p{L}\p{M} .'-]+$/u),
  discipline: z.enum(disciplines),
  level: z.enum(levels),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  institution: z.string().trim().max(160).optional().default(''),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/),
  region: z.string().trim().max(100).optional().default(''),
  dataRegion: z.enum(['global', 'eu', 'uk', 'us', 'ca', 'ng', 'za', 'other']).optional().default('global'),
  units: z.enum(['metric', 'imperial'])
});
const requestSchema = z.object({
  documentType: z.enum(['student_id', 'license_number']),
  identifier: z.string().trim().min(2).max(128).regex(/^[\p{L}\p{N} ._/-]+$/u)
});
const reviewSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  decisionNote: z.string().trim().max(1000).optional().default('')
});
const requestIdSchema = z.string().uuid();

function createProfileRouter({ authService }) {
  const router = express.Router();
  router.use(requireAuth(authService));

  router.get('/', async (req, res) => {
    res.json({ profile: await authService.getProfile(req.auth.id) });
  });

  router.patch('/', validate(profileSchema), async (req, res) => {
    const profile = await authService.updateProfile(req.auth.id, req.validatedBody);
    res.json({ profile });
  });

  router.post('/verification-requests', validate(requestSchema), async (req, res) => {
    const request = await authService.createVerificationRequest(
      req.auth.id,
      req.validatedBody.documentType,
      req.validatedBody.identifier
    );
    res.status(201).json({
      request: {
        id: request.id,
        status: request.status,
        submittedAt: request.submitted_at
      }
    });
  });

  router.get('/verification-requests/status', async (req, res) => {
    const profile = await authService.getProfile(req.auth.id);
    res.json({ status: profile.verification_status || null });
  });

  router.get(
    '/admin/verification-requests',
    requireRole('admin'),
    async (req, res) => {
      res.json({ requests: await authService.listPendingVerificationRequests() });
    }
  );

  router.patch(
    '/admin/verification-requests/:id',
    requireRole('admin'),
    (req, res, next) => {
      const parsed = requestIdSchema.safeParse(req.params.id);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Request data is invalid.' });
      }
      req.verificationRequestId = parsed.data;
      return next();
    },
    validate(reviewSchema),
    async (req, res) => {
      const result = await authService.reviewVerificationRequest(
        req.verificationRequestId,
        req.auth.id,
        req.validatedBody.status,
        req.validatedBody.decisionNote
      );
      res.json({ request: result });
    }
  );

  return router;
}

module.exports = { createProfileRouter };
