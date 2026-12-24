const express = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../middleware/auth');

const disciplines = [
  'medicine and surgery', 'nursing', 'medical laboratory science', 'public health', 'pharmacy'
];
const difficulties = ['beginner', 'intermediate', 'advanced'];

function createLearningRouter({ authService, repository }) {
  const router = express.Router();
  router.use(requireAuth(authService));
  router.use((req, res, next) => {
    if (!repository && req.path !== '/certificate-config') {
      return res.status(503).json({ error: 'Learning content is temporarily unavailable.' });
    }
    return next();
  });

  router.get('/catalog', async (req, res) => {
    const discipline = disciplines.includes(req.query.discipline) ? req.query.discipline : undefined;
    const difficulty = difficulties.includes(req.query.difficulty) ? req.query.difficulty : undefined;
    return res.json(await repository.catalog({ discipline, difficulty }));
  });

  router.get('/cases/:id', async (req, res) => {
    const learningCase = await repository.getCase(req.params.id);
    if (!learningCase) return res.status(404).json({ error: 'Learning case not found.' });
    return res.json({ case: learningCase });
  });

  router.post('/cases/:id/attempt', async (req, res) => {
    const schema = z.object({
      responses: z.record(z.string(), z.string().min(1).max(500))
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Attempt data is invalid.' });
    const result = await repository.submitCase(req.auth.id, req.params.id, parsed.data.responses);
    if (!result) return res.status(404).json({ error: 'Learning case not found.' });
    return res.status(201).json(result);
  });

  router.post('/quiz/:trackId/attempt', async (req, res) => {
    const schema = z.object({
      answers: z.record(z.string().uuid(), z.string().min(1).max(500))
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Quiz answers are invalid.' });
    const result = await repository.submitQuiz(req.auth.id, req.params.trackId, parsed.data.answers);
    if (!result) return res.status(404).json({ error: 'Published quiz questions were not found.' });
    return res.status(201).json(result);
  });

  router.get('/attempts', async (req, res) => res.json(await repository.attempts(req.auth.id)));

  router.get('/certificate-config', (req, res) => res.json({
    accreditationId: process.env.LEARNING_ACCREDITATION_ID || null,
    accredited: Boolean(process.env.LEARNING_ACCREDITATION_ID)
  }));

  const adminRouter = express.Router();
  adminRouter.use(requireRole('admin'));
  adminRouter.patch('/:kind/:id', async (req, res) => {
    const methods = {
      tracks: 'updateTrack',
      cases: 'updateCase',
      questions: 'updateQuestion'
    };
    if (!methods[req.params.kind]) return res.status(404).json({ error: 'Content type not found.' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Content data is invalid.' });
    }
    const updated = await repository[methods[req.params.kind]](req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Content not found or no editable fields supplied.' });
    return res.json({ content: updated });
  });
  router.use('/admin', adminRouter);

  return router;
}

module.exports = { createLearningRouter };
