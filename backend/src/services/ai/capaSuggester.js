'use strict';

/**
 * Suggests root causes and corrective actions for findings (AUD-FR-14).
 *
 * The output is validated like the question generator's. If the provider
 * fails or returns nothing usable for a finding, a neutral template is used
 * so the CAPA task is still opened (AUD-NFR-06); the auditor edits it.
 */
const config = require('../../config/env');
const { capaSystemPrompt, capaUserPrompt } = require('./capaPrompt');
const { parseJson } = require('./questionGenerator');
const { withRetry } = require('./retry');

const PROVIDERS = {
  mock: require('./providers/mock'),
  gemini: require('./providers/gemini'),
  openai_compatible: require('./providers/openaiCompatible'),
};

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 1000) : '');

function template(f) {
  const turkish = /[çğıöşüÇĞİÖŞÜ]/u.test(`${f.clause_text} ${f.question}`);
  return turkish
    ? {
        root_cause: `Madde ${f.clause_no} gereğinin uygulanmasını güvence altına alan bir kontrol adımı bulunmuyor.`,
        action: `Madde ${f.clause_no} için sorumlu belirlenmeli, süreç adımı tanımlanmalı ve uygulama bir sonraki dönemde doğrulanmalıdır.`,
      }
    : {
        root_cause: `There is no control step that ensures the requirement of clause ${f.clause_no} is applied.`,
        action: `Assign an owner for clause ${f.clause_no}, define the process step and verify it in the next period.`,
      };
}

/**
 * @param {Array<{ref:string, clause_no:string, clause_text:string, question:string, description:string}>} items
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<Map<string, {root_cause:string, action:string, suggested_by:string}>>}
 */
async function suggestCapa(items, options = {}) {
  const result = new Map();
  if (items.length === 0) return result;
  const { provider, model, apiKey, baseUrl, timeoutMs, thinking } = config.ai;
  let parsed = null;
  try {
    const raw = await withRetry(
      () =>
        PROVIDERS[provider].complete(
          { system: capaSystemPrompt(), user: capaUserPrompt(items) },
          {
            model,
            apiKey,
            baseUrl,
            timeoutMs,
            thinking,
            task: 'capa',
            findings: items,
            fetchImpl: options.fetchImpl,
          }
        ),
      { sleep: options.sleep }
    );
    parsed = parseJson(raw);
  } catch (err) {
    console.error(`AI provider "${provider}" failed to suggest CAPA:`, err.message);
  }
  const suggestions = new Map(
    (Array.isArray(parsed?.items) ? parsed.items : []).map((x) => [String(x?.ref), x])
  );
  for (const f of items) {
    const s = suggestions.get(String(f.ref));
    const rootCause = clean(s?.root_cause);
    const action = clean(s?.action);
    result.set(
      String(f.ref),
      rootCause.length >= 5 && action.length >= 5
        ? { root_cause: rootCause, action, suggested_by: provider }
        : { ...template(f), suggested_by: 'template' }
    );
  }
  return result;
}

module.exports = { suggestCapa };
