const SESSION_COOKIE_NAME = 'unify_session';

function requireAuth(authService) {
  return async (req, res, next) => {
    try {
      const token = req.cookies[SESSION_COOKIE_NAME];
      const user = await authService.authenticate(token);
      if (!user) {
        return res.status(401).json({ error: 'Authentication is required.' });
      }
      res.setHeader('Cache-Control', 'no-store');
      req.auth = user;
      req.sessionToken = token;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

module.exports = { SESSION_COOKIE_NAME, requireAuth, requireRole };
