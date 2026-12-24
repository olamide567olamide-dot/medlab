const express = require('express');
const { requireAuth } = require('../middleware/auth');

function createDashboardRouter({ authService, dashboardRepository }) {
  const router = express.Router();
  router.use(requireAuth(authService));

  router.get('/', async (req, res) => {
    if (!dashboardRepository) {
      return res.status(503).json({ error: 'Dashboard data is temporarily unavailable.' });
    }
    return res.json(await dashboardRepository.overview(req.auth.id));
  });

  router.get('/cases', async (req, res) => {
    if (!dashboardRepository) {
      return res.status(503).json({ error: 'Dashboard data is temporarily unavailable.' });
    }
    return res.json(await dashboardRepository.cases(req.auth.id));
  });

  router.get('/notifications', async (req, res) => {
    if (!dashboardRepository) {
      return res.status(503).json({ error: 'Dashboard data is temporarily unavailable.' });
    }
    return res.json(await dashboardRepository.notifications(req.auth.id));
  });

  return router;
}

module.exports = { createDashboardRouter };
