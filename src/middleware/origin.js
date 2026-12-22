function restrictOrigins(allowedOrigins) {
  const allowed = new Set(allowedOrigins);

  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && !allowed.has(origin)) {
      return res.status(403).json({ error: 'Origin is not allowed.' });
    }
    return next();
  };
}

module.exports = { restrictOrigins };
