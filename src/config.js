require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name} is required. Set it in your local .env file.`);
  }
  return value.trim();
}

function positiveInteger(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function loadAIConfig(nodeEnv = process.env.NODE_ENV || 'development') {
  const aiProvider = (process.env.AI_PROVIDER || 'mock').trim();
  if (!['mock', 'openai-compatible', 'groq'].includes(aiProvider)) {
    throw new Error('AI_PROVIDER must be mock, openai-compatible, or groq.');
  }
  if (nodeEnv === 'production' && aiProvider === 'mock') {
    throw new Error('AI_PROVIDER must use a configured model provider in production.');
  }
  const groqApiKey = (process.env.GROQ_API_KEY || '').trim();
  if (aiProvider === 'groq' && !groqApiKey) {
    throw new Error('GROQ_API_KEY is required when AI_PROVIDER=groq.');
  }
  const groqModel = (process.env.GROQ_MODEL || '').trim() || 'openai/gpt-oss-120b';
  const groqBaseUrl = (process.env.GROQ_BASE_URL || '').trim().replace(/\/+$/, '')
    || 'https://api.groq.com/openai/v1';
  const aiModel = aiProvider === 'groq'
    ? groqModel
    : (process.env.AI_MODEL || (aiProvider === 'mock' ? 'unify-medic-mock-v1' : '')).trim();
  if (!aiModel) {
    throw new Error('AI_MODEL is required when using a hosted AI provider.');
  }
  const aiApiKey = (process.env.AI_API_KEY || '').trim();
  const aiBaseUrl = (process.env.AI_BASE_URL
    || (aiProvider === 'openai-compatible' ? 'https://api.openai.com/v1' : '')).trim().replace(/\/+$/, '');
  if (aiProvider === 'openai-compatible') {
    let parsedAiBaseUrl;
    try {
      parsedAiBaseUrl = new URL(aiBaseUrl);
    } catch {
      throw new Error('AI_BASE_URL must be a valid HTTP(S) URL.');
    }
    if (!['http:', 'https:'].includes(parsedAiBaseUrl.protocol)
      || parsedAiBaseUrl.username
      || parsedAiBaseUrl.password
      || parsedAiBaseUrl.search
      || parsedAiBaseUrl.hash) {
      throw new Error('AI_BASE_URL must be an HTTP(S) base URL without credentials, query, or fragment.');
    }
    if (nodeEnv === 'production' && parsedAiBaseUrl.protocol !== 'https:') {
      throw new Error('AI_BASE_URL must use HTTPS in production.');
    }
    if (parsedAiBaseUrl.hostname === 'api.openai.com' && !aiApiKey) {
      throw new Error('AI_API_KEY is required for the OpenAI hosted endpoint.');
    }
  }
  if (aiProvider === 'groq') {
    let parsedGroqBaseUrl;
    try {
      parsedGroqBaseUrl = new URL(groqBaseUrl);
    } catch {
      throw new Error('GROQ_BASE_URL must be a valid HTTP(S) URL.');
    }
    if (!['http:', 'https:'].includes(parsedGroqBaseUrl.protocol)
      || parsedGroqBaseUrl.username
      || parsedGroqBaseUrl.password
      || parsedGroqBaseUrl.search
      || parsedGroqBaseUrl.hash) {
      throw new Error('GROQ_BASE_URL must be an HTTP(S) base URL without credentials, query, or fragment.');
    }
    if (nodeEnv === 'production' && parsedGroqBaseUrl.protocol !== 'https:') {
      throw new Error('GROQ_BASE_URL must use HTTPS in production.');
    }
  }
  const aiTimeoutMs = positiveInteger('AI_TIMEOUT_MS', 20000);
  const aiMaxRetries = Number(process.env.AI_MAX_RETRIES || 2);
  if (!Number.isInteger(aiMaxRetries) || aiMaxRetries < 0 || aiMaxRetries > 5) {
    throw new Error('AI_MAX_RETRIES must be an integer between 0 and 5.');
  }
  const aiEmbeddingModel = (process.env.AI_EMBEDDING_MODEL
    || (['mock', 'groq'].includes(aiProvider) ? 'local-hash-1536-v1' : 'text-embedding-3-small')).trim();
  const aiEmbeddingDimensions = Number(process.env.AI_EMBEDDING_DIMENSIONS || 1536);
  if (!aiEmbeddingModel || !Number.isInteger(aiEmbeddingDimensions)
    || aiEmbeddingDimensions <= 0 || aiEmbeddingDimensions > 2000) {
    throw new Error('AI_EMBEDDING_DIMENSIONS must be an integer between 1 and 2000, and AI_EMBEDDING_MODEL is required.');
  }

  return {
    aiProvider,
    aiModel,
    aiApiKey,
    aiBaseUrl,
    groqApiKey,
    groqBaseUrl,
    aiTimeoutMs,
    aiMaxRetries,
    aiEmbeddingModel,
    aiEmbeddingDimensions
  };
}

function loadConfig() {
  const appBaseUrl = required('APP_BASE_URL').replace(/\/+$/, '');
  let base;
  try {
    base = new URL(appBaseUrl);
  } catch {
    throw new Error('APP_BASE_URL must be a valid HTTP(S) URL.');
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.pathname !== '/') {
    throw new Error('APP_BASE_URL must be an HTTP(S) origin without a path.');
  }

  const allowedOrigins = required('CORS_ORIGINS')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error('Every CORS_ORIGINS entry must be a valid HTTP(S) origin.');
      }
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
        throw new Error('CORS_ORIGINS entries must be origins without paths or trailing slashes.');
      }
      return parsed.origin;
    });

  if (!allowedOrigins.includes(base.origin)) {
    throw new Error('CORS_ORIGINS must include APP_BASE_URL.');
  }

  const encryptionKey = required('APP_ENCRYPTION_KEY');
  const decodedKey = Buffer.from(encryptionKey, 'base64');
  if (decodedKey.length !== 32 || decodedKey.toString('base64') !== encryptionKey) {
    throw new Error('APP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  }

  const smtpPort = positiveInteger('SMTP_PORT', 587);
  const port = positiveInteger('PORT', 10000);
  const nodeEnv = process.env.NODE_ENV || 'development';
  const supportEmail = required('SUPPORT_EMAIL');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
    throw new Error('SUPPORT_EMAIL must be a valid email address.');
  }
  const aiConfig = loadAIConfig(nodeEnv);

  return {
    appBaseUrl,
    allowedOrigins: [...new Set(allowedOrigins)],
    encryptionKey: decodedKey,
    nodeEnv,
    port,
    sessionTtlDays: positiveInteger('SESSION_TTL_DAYS', 7),
    loginMaxAttempts: positiveInteger('LOGIN_MAX_ATTEMPTS', 5),
    loginLockoutMinutes: positiveInteger('LOGIN_LOCKOUT_MINUTES', 15),
    emailVerificationTtlMinutes: positiveInteger('EMAIL_VERIFICATION_TTL_MINUTES', 1440),
    passwordResetTtlMinutes: positiveInteger('PASSWORD_RESET_TTL_MINUTES', 30),
    ...aiConfig,
    sentryDsn: (process.env.SENTRY_DSN || '').trim(),
    supportEmail,
    smtp: {
      host: required('SMTP_HOST'),
      port: smtpPort,
      secure: process.env.SMTP_SECURE === 'true',
      user: required('SMTP_USER'),
      pass: required('SMTP_PASS'),
      from: required('EMAIL_FROM')
    }
  };
}

module.exports = { loadAIConfig, loadConfig };
