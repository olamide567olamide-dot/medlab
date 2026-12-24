const Sentry = require('@sentry/node');

let initialized = false;

function sanitizeEvent(event) {
  if (!event.request) return event;
  const request = event.request;
  const sanitizedRequest = {};
  if (request.method) sanitizedRequest.method = request.method;
  if (request.url) {
    try {
      const url = new URL(request.url);
      sanitizedRequest.url = `${url.origin}${url.pathname}`;
    } catch {
      sanitizedRequest.url = String(request.url).split('?')[0].split('#')[0];
    }
  }
  event.request = sanitizedRequest;
  return event;
}

function initializeSentry(config) {
  if (initialized || !config.sentryDsn) return;
  Sentry.init({
    dsn: config.sentryDsn,
    environment: config.nodeEnv,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: sanitizeEvent,
    beforeBreadcrumb: () => null
  });
  initialized = true;
}

function captureServerError(error, requestId, errorCode) {
  if (!initialized) return;
  Sentry.captureException(error, {
    tags: {
      request_id: requestId || 'unavailable',
      error_code: errorCode || 'UNEXPECTED_ERROR'
    }
  });
}

module.exports = { captureServerError, initializeSentry, sanitizeEvent };
