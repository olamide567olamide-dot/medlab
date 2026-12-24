const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../middleware/auth');
const { containsPotentialIdentifier } = require('../services/cases/caseSchema');

const postSchema = z.object({
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(10000)
}).strict();
const commentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  parentId: z.string().uuid().optional()
}).strict();
const reportSchema = z.object({
  reason: z.string().trim().min(5).max(2000),
  postId: z.string().uuid().optional(),
  commentId: z.string().uuid().optional(),
  contributionId: z.string().uuid().optional()
}).strict();

const writeLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

function createCommunityRouter({ authService, repository, emailService }) {
  const router = express.Router();
  router.use(requireAuth(authService));
  router.use((req, res, next) => {
    if (!repository) return res.status(503).json({ error: 'Community services are temporarily unavailable.' });
    return next();
  });

  router.get('/spaces', async (req, res) => res.json(await repository.listSpaces()));
  router.get('/spaces/:id/posts', async (req, res) => res.json(await repository.listPosts(req.params.id)));

  router.post('/spaces/:id/posts', writeLimit, async (req, res) => {
    const parsed = postSchema.safeParse(req.body);
    if (!parsed.success || containsPotentialIdentifier(parsed.data)) {
      return res.status(parsed.success ? 422 : 400).json({
        error: parsed.success
          ? 'Possible identifying information was detected. Remove it before posting.'
          : 'Post data is invalid.',
        code: parsed.success ? 'POTENTIAL_IDENTIFIER' : 'INVALID_POST'
      });
    }
    const post = await repository.createPost(req.params.id, req.auth.id, parsed.data);
    if (!post) return res.status(404).json({ error: 'Space not found.' });
    return res.status(201).json({ post });
  });

  router.get('/posts/:id/comments', async (req, res) => res.json(await repository.listComments(req.params.id)));

  router.post('/posts/:id/comments', writeLimit, async (req, res) => {
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success || containsPotentialIdentifier(parsed.data)) {
      return res.status(parsed.success ? 422 : 400).json({
        error: parsed.success
          ? 'Possible identifying information was detected. Remove it before commenting.'
          : 'Comment data is invalid.',
        code: parsed.success ? 'POTENTIAL_IDENTIFIER' : 'INVALID_COMMENT'
      });
    }
    const comment = await repository.createComment(req.params.id, req.auth.id, parsed.data);
    if (!comment) return res.status(404).json({ error: 'Post not found.' });
    await repository.notifyReplyAndMentions({
      postId: req.params.id,
      commentId: comment.id,
      authorId: req.auth.id,
      body: parsed.data.body,
      emailService
    });
    return res.status(201).json({ comment });
  });

  router.post('/posts/:id/reactions', writeLimit, async (req, res) => {
    const schema = z.object({ reaction: z.enum(['helpful', 'insightful', 'support']) }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Reaction is invalid.' });
    const reaction = await repository.reactPost(req.params.id, req.auth.id, parsed.data.reaction);
    if (!reaction) return res.status(404).json({ error: 'Post not found.' });
    return res.status(201).json({ reaction });
  });

  router.post('/spaces/:id/follow', async (req, res) => {
    const followed = await repository.followSpace(req.params.id, req.auth.id);
    if (!followed) return res.status(404).json({ error: 'Space not found.' });
    return res.status(201).json({ following: true });
  });

  router.post('/posts/:id/follow', async (req, res) => {
    const followed = await repository.followPost(req.params.id, req.auth.id);
    if (!followed) return res.status(404).json({ error: 'Post not found.' });
    return res.status(201).json({ following: true });
  });

  router.post('/rooms/:id/contributions', writeLimit, async (req, res) => {
    const schema = z.object({ body: z.string().trim().min(2).max(10000), discipline: z.string().trim().min(2).max(100) }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || containsPotentialIdentifier(parsed.data)) {
      return res.status(parsed.success ? 422 : 400).json({
        error: parsed.success ? 'Possible identifying information was detected.' : 'Contribution data is invalid.',
        code: parsed.success ? 'POTENTIAL_IDENTIFIER' : 'INVALID_CONTRIBUTION'
      });
    }
    const contribution = await repository.createContribution(req.params.id, req.auth.id, parsed.data);
    if (!contribution) return res.status(403).json({ error: 'Case room membership or contribution access is not available.' });
    return res.status(201).json({ contribution });
  });

  router.post('/reports', writeLimit, async (req, res) => {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Report data is invalid.' });
    const report = await repository.createReport(req.auth.id, parsed.data);
    if (!report) return res.status(404).json({ error: 'Reported content not found.' });
    return res.status(201).json({ report });
  });

  const moderator = express.Router();
  moderator.use(requireRole('moderator', 'admin'));
  moderator.post('/actions', async (req, res) => {
    const schema = z.object({
      userId: z.string().uuid(),
      action: z.enum(['hide', 'warn', 'ban']),
      reason: z.string().trim().min(5).max(2000),
      postId: z.string().uuid().optional(),
      commentId: z.string().uuid().optional(),
      contributionId: z.string().uuid().optional()
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Moderation action is invalid.' });
    const action = await repository.moderate(req.auth.id, parsed.data);
    if (!action) return res.status(404).json({ error: 'Target not found.' });
    return res.status(201).json({ action });
  });
  moderator.post('/appeals/:id/review', async (req, res) => {
    const schema = z.object({ status: z.enum(['approved', 'rejected']) }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Appeal decision is invalid.' });
    const appeal = await repository.reviewAppeal(req.params.id, req.auth.id, parsed.data.status);
    if (!appeal) return res.status(404).json({ error: 'Appeal not found.' });
    return res.json({ appeal });
  });
  router.use('/moderation', moderator);

  router.post('/appeals', writeLimit, async (req, res) => {
    const schema = z.object({
      actionId: z.string().uuid(),
      explanation: z.string().trim().min(5).max(2000)
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Appeal is invalid.' });
    const appeal = await repository.createAppeal(req.auth.id, parsed.data);
    if (!appeal) return res.status(403).json({ error: 'Appeal target is not available.' });
    return res.status(201).json({ appeal });
  });

  return router;
}

module.exports = { createCommunityRouter };
