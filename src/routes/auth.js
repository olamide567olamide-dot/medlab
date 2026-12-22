const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { validate } = require('../middleware/validate');
const { requireAuth, SESSION_COOKIE_NAME } = require('../middleware/auth');

const emailSchema = z.string().trim().email().max(320).transform((email) => email.toLowerCase());
const passwordSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/)
  .refine((password) => Buffer.byteLength(password, 'utf8') <= 72, 'Password is too long.');
const nameSchema = z.string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\p{L}\p{M} .'-]+$/u);
const disciplineSchema = z.enum([
  'medicine and surgery',
  'nursing',
  'medical laboratory science',
  'public health',
  'pharmacy',
  'other'
]);
const levelSchema = z.enum([
  'student',
  'intern or resident',
  'practising professional',
  'educator',
  'researcher'
]);
const languageSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/);
const countrySchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/);

const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  discipline: disciplineSchema,
  level: levelSchema,
  country: countrySchema,
  institution: z.string().trim().max(160).optional().default(''),
  language: languageSchema,
  termsAccepted: z.literal(true),
  privacyAccepted: z.literal(true)
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  code: z.string().regex(/^\d{6}$/).optional(),
  remember: z.boolean().optional().default(false)
});

const resetRequestSchema = z.object({ email: emailSchema });
const resetSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i),
  password: passwordSchema
});
const verifySchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i) });
const totpEnableSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});
const registrationLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});
const verificationLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});
const passwordResetLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function cookieOptions(nodeEnv) {
  return {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: 'lax',
    path: '/'
  };
}

function createAuthRouter({ authService, config }) {
  const router = express.Router();
  const requireUser = requireAuth(authService);

  router.use(authLimit);

  router.post('/register', registrationLimit, validate(registerSchema), async (req, res) => {
    await authService.register(req.validatedBody);
    res.status(202).json({
      message: 'If an account can be created for this address, check your email for next steps.'
    });
  });

  router.post('/login', loginLimit, validate(loginSchema), async (req, res) => {
    const session = await authService.login(req.validatedBody);
    const maxAge = Math.max(0, session.expiresAt.getTime() - Date.now());
    res.cookie(SESSION_COOKIE_NAME, session.token, {
      ...cookieOptions(config.nodeEnv),
      maxAge
    });
    res.json({ user: session.user });
  });

  router.post('/logout', async (req, res) => {
    await authService.logout(req.cookies[SESSION_COOKIE_NAME]);
    res.clearCookie(SESSION_COOKIE_NAME, cookieOptions(config.nodeEnv));
    res.status(204).end();
  });

  router.post('/refresh', async (req, res) => {
    const session = await authService.refresh(req.cookies[SESSION_COOKIE_NAME]);
    const maxAge = Math.max(0, session.expiresAt.getTime() - Date.now());
    res.cookie(SESSION_COOKIE_NAME, session.token, {
      ...cookieOptions(config.nodeEnv),
      maxAge
    });
    res.json({ user: session.user });
  });

  router.post('/email/verify', verificationLimit, validate(verifySchema), async (req, res) => {
    await authService.verifyEmail(req.validatedBody.token);
    res.json({ message: 'Email verified. You can now log in.' });
  });

  router.post('/email/verification-request', verificationLimit, validate(resetRequestSchema), async (req, res) => {
    await authService.requestEmailVerification(req.validatedBody.email);
    res.status(202).json({
      message: 'If an account needs email verification, a verification email will be sent.'
    });
  });

  router.post('/password/reset-request', passwordResetLimit, validate(resetRequestSchema), async (req, res) => {
    await authService.requestPasswordReset(req.validatedBody.email);
    res.status(202).json({
      message: 'If an account exists for this address, a password reset email will be sent.'
    });
  });

  router.post('/password/reset', passwordResetLimit, validate(resetSchema), async (req, res) => {
    await authService.resetPassword(req.validatedBody.token, req.validatedBody.password);
    res.json({ message: 'Password reset. You can now log in.' });
  });

  router.get('/me', requireUser, (req, res) => {
    res.json({ user: req.auth });
  });

  router.post('/totp/setup', requireUser, async (req, res) => {
    res.json(await authService.setupTotp(req.auth));
  });

  router.post('/totp/enable', requireUser, validate(totpEnableSchema), async (req, res) => {
    await authService.enableTotp(req.auth.id, req.validatedBody.code);
    res.json({ message: 'Two-factor authentication enabled.' });
  });

  return router;
}

module.exports = { createAuthRouter };
