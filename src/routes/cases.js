const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const {
  caseInputSchema,
  containsPotentialIdentifier,
  normalizeCaseUnits
} = require('../services/cases/caseSchema');

const caseIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const caseWriteLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function validateCase(req, res, next) {
  if (containsPotentialIdentifier(req.body)) {
    return res.status(422).json({
      error: 'Possible patient-identifying information was detected. Remove it before saving.',
      code: 'POTENTIAL_IDENTIFIER'
    });
  }
  const parsed = caseInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Case data is invalid.' });
  }
  req.caseData = normalizeCaseUnits(parsed.data);
  return next();
}

function validateCaseId(req, res, next) {
  if (!caseIdPattern.test(req.params.id)) {
    return res.status(400).json({ error: 'Case ID is invalid.' });
  }
  return next();
}

function createCasesRouter({ authService, caseRepository }) {
  const router = express.Router();
  router.use(requireAuth(authService));

  router.get('/', async (req, res) => {
    if (!caseRepository) {
      return res.status(503).json({ error: 'Case storage is temporarily unavailable.' });
    }
    return res.json({ cases: await caseRepository.listForUser(req.auth.id) });
  });

  router.post('/', caseWriteLimit, validateCase, async (req, res) => {
    if (!caseRepository) {
      return res.status(503).json({ error: 'Case storage is temporarily unavailable.' });
    }
    const savedCase = await caseRepository.create(req.auth.id, req.caseData);
    return res.status(201).json({ case: savedCase });
  });

  router.get('/:id', validateCaseId, async (req, res) => {
    if (!caseRepository) {
      return res.status(503).json({ error: 'Case storage is temporarily unavailable.' });
    }
    const savedCase = await caseRepository.findForUser(req.params.id, req.auth.id);
    if (!savedCase) return res.status(404).json({ error: 'Case not found.' });
    return res.json({ case: savedCase });
  });

  router.post('/:id/duplicate', caseWriteLimit, validateCaseId, async (req, res) => {
    if (!caseRepository) {
      return res.status(503).json({ error: 'Case storage is temporarily unavailable.' });
    }
    const savedCase = await caseRepository.duplicate(req.params.id, req.auth.id);
    if (!savedCase) return res.status(404).json({ error: 'Case not found.' });
    return res.status(201).json({ case: savedCase });
  });

  router.put('/:id', caseWriteLimit, validateCaseId, validateCase, async (req, res) => {
    if (!caseRepository) {
      return res.status(503).json({ error: 'Case storage is temporarily unavailable.' });
    }
    const savedCase = await caseRepository.update(req.params.id, req.auth.id, req.caseData);
    if (!savedCase) return res.status(404).json({ error: 'Case not found.' });
    return res.json({ case: savedCase });
  });

  return router;
}

module.exports = { createCasesRouter };
