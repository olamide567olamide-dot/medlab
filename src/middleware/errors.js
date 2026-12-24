const { captureServerError } = require('../services/monitoring/sentry');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found.' });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;
  const code = error.code || 'UNEXPECTED_ERROR';

  if (status >= 500) {
    console.error('Request failed.', { requestId: req.id, code });
    captureServerError(error, req.id, code);
  }

  return res.status(status).json({
    error: status === 500 ? 'An unexpected error occurred.' : error.message,
    ...error.details
  });
}

module.exports = { notFound, errorHandler };
