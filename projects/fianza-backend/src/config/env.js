const VALID_SAMESITE = new Set(['lax', 'strict', 'none']);

function parsePositiveInt(raw, fallback, name) {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return n;
}

function loadEnv(rawEnv = process.env) {
  const mongoUri = typeof rawEnv.MONGO_URI === 'string' ? rawEnv.MONGO_URI.trim() : '';
  if (!mongoUri) {
    throw new Error('MONGO_URI is required');
  }

  const jwtSecret = typeof rawEnv.JWT_SECRET === 'string' ? rawEnv.JWT_SECRET : '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }

  const corsOriginRaw =
    typeof rawEnv.CORS_ORIGIN === 'string' ? rawEnv.CORS_ORIGIN.trim() : '';
  if (!corsOriginRaw) {
    throw new Error('CORS_ORIGIN is required');
  }
  const corsOrigins = corsOriginRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (corsOrigins.length === 0 || corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGIN must be an explicit allowlist without "*"');
  }

  const cookieSameSite = (rawEnv.COOKIE_SAMESITE || 'lax').toLowerCase();
  if (!VALID_SAMESITE.has(cookieSameSite)) {
    throw new Error('COOKIE_SAMESITE must be one of: lax, strict, none');
  }

  const sessionDays = parsePositiveInt(rawEnv.SESSION_DAYS, 7, 'SESSION_DAYS');
  if (sessionDays < 1) {
    throw new Error('SESSION_DAYS must be at least 1');
  }

  const trustProxy = parsePositiveInt(rawEnv.TRUST_PROXY, 0, 'TRUST_PROXY');
  const port = parsePositiveInt(rawEnv.PORT, 5000, 'PORT');
  const isProd = rawEnv.NODE_ENV === 'production';
  const cookieSecure = cookieSameSite === 'none' ? true : isProd;

  return {
    nodeEnv: rawEnv.NODE_ENV || 'development',
    port,
    mongoUri,
    jwtSecret,
    corsOrigins,
    cookieSameSite,
    cookieSecure,
    sessionDays,
    trustProxy,
    returnTokenInBody: rawEnv.RETURN_TOKEN_IN_BODY === 'true',
    cloudinary: {
      cloudName: rawEnv.CLOUDINARY_CLOUD_NAME || '',
      apiKey: rawEnv.CLOUDINARY_API_KEY || '',
      apiSecret: rawEnv.CLOUDINARY_API_SECRET || '',
    },
    ai: {
      geminiApiKey: rawEnv.GEMINI_API_KEY || rawEnv.AI_API_KEY || '',
      model: rawEnv.AI_MODEL || 'gemini-2.5-flash',
    },
  };
}

let cachedConfig = null;
function getConfig() {
  if (!cachedConfig) {
    cachedConfig = loadEnv(process.env);
  }
  return cachedConfig;
}

module.exports = { loadEnv, getConfig };
