'use strict';

/**
 * Prompt for suggesting the root cause and corrective action of audit
 * findings (AUD-FR-14). Only regulation text, the audit question and the
 * auditor's finding description are sent - never names, scores or ids of
 * people (AUD-NFR-02).
 */
const CAPA_PROMPT_VERSION = 'capa-1.0';

function capaSystemPrompt() {
  return `You are an assistant to a university quality auditor (ISO 9001, clause 10.2).
For each audit finding, suggest a likely root cause and one concrete corrective action.

Rules:
1. Base the suggestion only on the regulation clause, the audit question and the finding.
2. Write in the language of the regulation; 1-2 sentences each, at most 400 characters.
3. The action must be something the department administration can do and verify.
4. Never include names, code, SQL or URLs.

Reply with JSON only, in this shape:
{"items":[{"ref":"1","root_cause":"...","action":"..."}]}`;
}

function capaUserPrompt(items) {
  return items
    .map(
      (f) =>
        `[${f.ref}] Clause ${f.clause_no}: ${f.clause_text}\nQuestion: ${f.question}\nFinding: ${f.description}`
    )
    .join('\n\n');
}

module.exports = { CAPA_PROMPT_VERSION, capaSystemPrompt, capaUserPrompt };
