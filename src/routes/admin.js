const express = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../middleware/auth');

function csv(rows) {
  if (!Array.isArray(rows) || !rows.length) return '';
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (value) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  };
  return [
    columns.join(','),
    ...rows.map((row) => columns.map((column) => escape(row[column])).join(','))
  ].join('\r\n');
}

function createAdminRouter({ authService, repository }) {
  const router = express.Router();
  router.use(requireAuth(authService));
  router.use(requireRole('moderator', 'admin'));
  router.use((req, res, next) => {
    if (!repository) return res.status(503).json({ error: 'Admin services are temporarily unavailable.' });
    return next();
  });

  router.get('/users', async (req, res) => res.json(await repository.users(req.query)));
  router.get('/verifications', requireRole('admin'), async (req, res) => res.json(await repository.verifications(req.query)));
  router.patch('/verifications/:id', requireRole('admin'), async (req, res) => {
    const schema = z.object({
      status: z.enum(['approved', 'rejected']),
      reason: z.string().trim().min(5).max(2000)
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Review data is invalid.' });
    const request = await repository.reviewVerification(req.params.id, req.auth.id, parsed.data.status, parsed.data.reason);
    if (!request) return res.status(404).json({ error: 'Pending verification request not found.' });
    await repository.audit(req.auth.id, 'verification_review', 'verification_request', request.id, parsed.data);
    return res.json({ request });
  });

  router.get('/reports', async (req, res) => res.json(await repository.reports(req.query)));
  router.patch('/reports/:id', async (req, res) => {
    const parsed = z.object({ status: z.enum(['reviewed', 'actioned', 'dismissed']) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Report status is invalid.' });
    const report = await repository.updateReport(req.params.id, parsed.data.status, req.auth.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    await repository.audit(req.auth.id, 'report_review', 'community_report', report.id, parsed.data);
    return res.json({ report });
  });

  router.get('/content', requireRole('admin'), async (req, res) => res.json(await repository.content(req.query)));
  router.patch('/content/:kind/:id', requireRole('admin'), async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Content data is invalid.' });
    }
    const content = await repository.updateContent(req.params.kind, req.params.id, req.body);
    if (!content) return res.status(404).json({ error: 'Content not found or no editable fields supplied.' });
    await repository.audit(req.auth.id, 'content_update', req.params.kind, req.params.id, req.body);
    return res.json({ content });
  });
  router.get('/ai-sessions', async (req, res) => {
    const result = await repository.aiSessions(req.query);
    await repository.audit(req.auth.id, 'sensitive_data_access', 'ai_sessions', null, {
      operation: 'admin_review_list',
      page: result.page,
      count: result.items.length
    });
    return res.json(result);
  });
  router.patch('/ai-sessions/:id/review', async (req, res) => {
    const parsed = z.object({
      correctedAnswer: z.record(z.string(), z.unknown()).optional().default({}),
      note: z.string().trim().max(2000).optional().default('')
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'AI review data is invalid.' });
    const review = await repository.reviewAiSession(
      req.params.id, req.auth.id, parsed.data.correctedAnswer, parsed.data.note);
    if (!review) return res.status(404).json({ error: 'AI session not found.' });
    await repository.audit(req.auth.id, 'ai_session_review', 'ai_session', req.params.id, {
      reviewed: true,
      note: parsed.data.note,
      correctedAnswerProvided: Boolean(parsed.data.correctedAnswer && Object.keys(parsed.data.correctedAnswer).length)
    });
    return res.json({ review });
  });

  router.get('/knowledge-queue', requireRole('admin'), async (req, res) => res.json(await repository.knowledgeQueue(req.query)));
  router.get('/analytics', requireRole('admin'), async (req, res) => res.json(await repository.analytics()));
  router.get('/audit-logs', requireRole('admin'), async (req, res) => res.json(await repository.auditLogs(req.query)));

  router.get('/export/:kind.csv', async (req, res) => {
    const rows = await repository.export(req.params.kind, req.query);
    if (!rows) return res.status(404).json({ error: 'Export type not found.' });
    await repository.audit(req.auth.id, 'admin_export', req.params.kind, null, { type: req.params.kind });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind}.csv"`);
    return res.send(csv(rows));
  });

  return router;
}

module.exports = { createAdminRouter, csv };
