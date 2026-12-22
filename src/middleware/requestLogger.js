const crypto = require('node:crypto');

function requestLogger(req, res, next) {
  req.id = crypto.randomUUID();
  const requestPath = req.path;
  const started = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    console.log(JSON.stringify({
      requestId: req.id,
      method: req.method,
      path: requestPath,
      status: res.statusCode,
      durationMs: Math.round(durationMs)
    }));
  });

  next();
}

module.exports = { requestLogger };
