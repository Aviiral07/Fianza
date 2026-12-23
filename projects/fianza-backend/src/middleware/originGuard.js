const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function createOriginGuard(allowedOrigins) {
  const allowSet = new Set(allowedOrigins);

  return function originGuard(req, res, next) {
    if (SAFE_METHODS.has(req.method)) {
      return next();
    }

    const origin = req.get('origin');
    if (origin !== undefined) {
      if (!allowSet.has(origin)) {
        return res.status(403).json({ message: 'Origin not allowed' });
      }
      return next();
    }

    const referer = req.get('referer');
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!allowSet.has(refOrigin)) {
          return res.status(403).json({ message: 'Origin not allowed' });
        }
      } catch {
        return res.status(403).json({ message: 'Origin not allowed' });
      }
    }

    return next();
  };
}

module.exports = { createOriginGuard };
