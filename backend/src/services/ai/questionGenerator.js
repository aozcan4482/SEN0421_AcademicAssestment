'use strict';

/**
 * Generates an audit question set from regulation clauses (AUD-FR-03/04).
 *
 * Whatever the provider returns is treated as untrusted input:
 *  - it must be JSON in the agreed shape;
 *  - a question must name an existing clause, otherwise it is dropped;
 *  - an automatic question must use a check from the catalogue with valid
 *    parameters, otherwise it is turned into a manual question;
 *  - text is trimmed and limited in length.
 * Provider errors never reveal keys or raw responses to the client.
 */
const config = require('../../config/env');
const HttpError = require('../../utils/HttpError');
const { CHECK_TYPES } = require('../audit/checkCatalog');
const { PROMPT_VERSION, systemPrompt, userPrompt } = require('./prompt');
const { withRetry } = require('./retry');

const PROVIDERS = {
  mock: require('./providers/mock'),
  gemini: require('./providers/gemini'),
  openai_compatible: require('./providers/openaiCompatible'),
};

const MAX_QUESTIONS = 200;
// eslint-disable-next-line no-control-regex -- removing control characters is the purpose
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Checks parameters against the catalogue definition of a check type.
 * @returns {object|null} the cleaned parameters, or null when invalid
 */
function validateParameters(checkType, parameters) {
  const def = CHECK_TYPES[checkType];
  if (!def) return null;
  const input =
    parameters && typeof parameters === 'object' && !Array.isArray(parameters) ? parameters : {};
  const clean = {};
  for (const [name, rule] of Object.entries(def.parameters)) {
    const value = input[name];
    if (value === undefined || value === null) {
      if (rule.required) return null;
      continue;
    }
    if (!Number.isInteger(value) || value < rule.min || value > rule.max) return null;
    clean[name] = value;
  }
  return clean;
}

function parseJson(raw) {
  const text = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Finds the clause a question refers to. Models sometimes cite a
 * sub-paragraph ("3(1)", "3.2") or add a word ("Madde 3", "Article 3");
 * these are matched to their clause. Unknown references give null.
 */
function findClause(byNo, ref) {
  const raw = String(ref ?? '').trim();
  if (byNo.has(raw)) return byNo.get(raw);
  const m = /^(?:madde|md\.?|article|art\.?|clause)?\s*(\d+[A-Za-z]?)(?=$|[\s(.,/-])/iu.exec(raw);
  return m && byNo.has(m[1]) ? byNo.get(m[1]) : null;
}

/**
 * @param {unknown} output parsed provider output
 * @param {Array<{clause_id:number, clause_no:string}>} clauses
 */
function normaliseOutput(output, clauses) {
  const byNo = new Map(clauses.map((c) => [String(c.clause_no), c]));
  const questions = [];
  const sections = Array.isArray(output?.sections) ? output.sections : [];
  for (const section of sections) {
    const title = cleanText(section?.title, 200) || 'General';
    for (const q of Array.isArray(section?.questions) ? section.questions : []) {
      if (questions.length >= MAX_QUESTIONS) break;
      const clause = findClause(byNo, q?.clause_no);
      const text = cleanText(q?.text, 1000);
      if (!clause || text.length < 10) continue;

      let mode = 'manual';
      let checkType = null;
      let parameters = {};
      if (q.mode === 'auto' && typeof q.check_type === 'string') {
        const params = validateParameters(q.check_type, q.parameters);
        if (params) {
          mode = 'auto';
          checkType = q.check_type;
          parameters = params;
        }
      }
      questions.push({
        section: title,
        clause_id: clause.clause_id,
        text,
        mode,
        check_type: checkType,
        parameters,
      });
    }
  }
  return questions;
}

/**
 * @param {{title:string, version:string}} regulation
 * @param {Array<{clause_id:number, clause_no:string, heading:string|null, text:string}>} clauses
 * @param {{ fetchImpl?: typeof fetch, sleep?: Function }} [options] for tests
 */
async function generateQuestions(regulation, clauses, options = {}) {
  const { provider, model, apiKey, baseUrl, timeoutMs, thinking } = config.ai;
  const prompt = { system: systemPrompt(), user: userPrompt(regulation, clauses) };

  let raw;
  try {
    raw = await withRetry(
      () =>
        PROVIDERS[provider].complete(prompt, {
          model,
          apiKey,
          baseUrl,
          timeoutMs,
          thinking,
          clauses,
          fetchImpl: options.fetchImpl,
        }),
      { sleep: options.sleep }
    );
  } catch (err) {
    console.error(`AI provider "${provider}" failed:`, err.message);
    throw new HttpError(502, 'The question generation service is not available. Try again later.');
  }

  const questions = normaliseOutput(parseJson(raw), clauses);
  if (questions.length === 0) {
    // Server log only: the start of the reply helps to see why it was unusable.
    console.error(
      `AI provider "${provider}" returned no usable questions. Reply starts with:`,
      String(raw ?? '').slice(0, 600)
    );
    throw new HttpError(502, 'The question generation service returned no usable questions.');
  }
  return { questions, provider, model, promptVersion: PROMPT_VERSION };
}

module.exports = { generateQuestions, normaliseOutput, validateParameters, parseJson, findClause };
