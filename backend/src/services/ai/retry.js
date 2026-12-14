'use strict';

/**
 * Retries an AI provider call when the service is temporarily busy
 * (HTTP 429 rate limit, 5xx overload). Free tiers answer "503 overloaded"
 * now and then; a short wait usually helps. Other errors - wrong key, unknown
 * model, timeouts - are not retried.
 */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRetry(call, { retries = 2, baseDelayMs = 2000, sleep = wait } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await call();
    } catch (err) {
      if (attempt >= retries || !RETRYABLE.has(err.status)) throw err;
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }
}

module.exports = { withRetry, RETRYABLE };
