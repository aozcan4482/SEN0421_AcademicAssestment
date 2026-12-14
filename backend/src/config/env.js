'use strict';

/**
 * Loads configuration from environment variables (.env in development).
 * The application refuses to start if a required value is missing, so a
 * misconfiguration is caught at startup instead of at the first request.
 */
const path = require('path');
const BACKEND_ROOT = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const REQUIRED = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET'];

const missing = REQUIRED.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missing.join(', ')}. ` +
      'Copy backend/.env.example to backend/.env and fill it in.'
  );
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const env = process.env.NODE_ENV || 'development';

// A short or guessable secret would let anyone forge tokens.
if (process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long.');
}

const catsMode = (process.env.CATS_MODE || 'live').toLowerCase();
if (!['live', 'mock'].includes(catsMode)) {
  throw new Error('CATS_MODE must be "live" or "mock".');
}
// The mock exists only to develop without real CATS accounts.
if (catsMode === 'mock' && env === 'production') {
  throw new Error('CATS_MODE=mock is not allowed when NODE_ENV=production.');
}

// Question generation (WP-14). "mock" needs no account or key and is the
// default, so development, tests and CI run without any external service.
const aiProvider = (process.env.AI_PROVIDER || 'mock').toLowerCase();
const AI_DEFAULT_MODELS = {
  mock: 'rule-based-v1',
  gemini: 'gemini-flash-lite-latest',
  openai_compatible: '',
};
if (!(aiProvider in AI_DEFAULT_MODELS)) {
  throw new Error('AI_PROVIDER must be "mock", "gemini" or "openai_compatible".');
}
const aiModel = process.env.AI_MODEL || AI_DEFAULT_MODELS[aiProvider];
if (aiProvider === 'gemini' && !process.env.AI_API_KEY) {
  throw new Error('AI_PROVIDER=gemini requires AI_API_KEY.');
}
if (aiProvider === 'openai_compatible' && (!process.env.AI_BASE_URL || !aiModel)) {
  throw new Error('AI_PROVIDER=openai_compatible requires AI_BASE_URL and AI_MODEL.');
}

module.exports = Object.freeze({
  env,
  server: {
    host: process.env.HOST || '0.0.0.0',
    port: toInt(process.env.PORT, 3000),
    // Set when the API runs behind a TLS-terminating reverse proxy (RSK-02),
    // so client IPs and rate limits use the real address.
    trustProxy: process.env.TRUST_PROXY === 'true',
  },
  db: {
    host: process.env.DB_HOST,
    port: toInt(process.env.DB_PORT, 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: toInt(process.env.DB_POOL_MAX, 10),
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
    loginRateLimit: toInt(process.env.LOGIN_RATE_LIMIT, 10),
  },
  uploads: {
    // Outside the source tree served by the API; never exposed as static files.
    dir: path.resolve(BACKEND_ROOT, process.env.UPLOAD_DIR || 'storage/uploads'),
    maxBytes: toInt(process.env.UPLOAD_MAX_MB, 10) * 1024 * 1024,
  },
  ai: {
    provider: aiProvider,
    model: aiModel,
    apiKey: process.env.AI_API_KEY || '',
    baseUrl: (
      process.env.AI_BASE_URL ||
      (aiProvider === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : '')
    ).replace(/\/+$/, ''),
    timeoutMs: toInt(process.env.AI_TIMEOUT_MS, 120000),
    // Gemini 3 models "think" before answering; a lower level answers faster.
    thinking: (process.env.AI_THINKING || '').toLowerCase(),
  },
  cats: {
    mode: catsMode,
    loginUrl: process.env.CATS_LOGIN_URL || 'https://cats.iku.edu.tr/portal/xlogin',
    timeoutMs: toInt(process.env.CATS_TIMEOUT_MS, 10000),
    mockPassword: process.env.CATS_MOCK_PASSWORD || '',
  },
});
