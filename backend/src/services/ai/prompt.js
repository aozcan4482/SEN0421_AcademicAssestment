'use strict';

/**
 * Prompt for generating an audit question set from regulation clauses
 * (AUD-FR-03, AUD-FR-04). Versioned so every stored question set records
 * exactly which instructions produced it (AUD-NFR-04).
 *
 * The model receives only the clause texts and the catalogue of automatic
 * checks. It may choose a check type and its parameters, never a query.
 */
const { listCheckTypes } = require('../audit/checkCatalog');

const PROMPT_VERSION = 'qs-1.0';
const MAX_INPUT_CHARS = 60000;

function systemPrompt() {
  const catalogue = listCheckTypes()
    .map((c) => {
      const params = Object.entries(c.parameters)
        .map(([name, p]) => `${name}: ${p.type} ${p.min}-${p.max}`)
        .join(', ');
      return `- ${c.check_type}: ${c.description}${params ? ` Parameters: { ${params} }` : ''}`;
    })
    .join('\n');

  return `You are an assistant to an academic quality auditor (ISO 19011).
You turn the clauses of a university regulation into a structured audit checklist.

Rules:
1. Create verifiable yes/no audit questions only for clauses that contain an obligation,
   a limit, a deadline or a responsibility. Skip purpose, scope, definitions and
   entry-into-force clauses.
2. Every question must name the clause it comes from in "clause_no", exactly as given.
   Never invent requirements that are not in the text.
3. Write each question in the language of the regulation, 10 to 300 characters long.
4. If a question can be answered by one of the automatic checks below, set
   "mode": "auto", the "check_type" and its "parameters" taken from the clause text.
   Otherwise set "mode": "manual" and "check_type": null; the auditor will collect evidence.
5. Never write SQL, code or URLs.
6. Group the questions into a few sections with short titles.

Automatic checks:
${catalogue}

Reply with JSON only, in this shape:
{"sections":[{"title":"...","questions":[{"clause_no":"3","text":"...","mode":"auto","check_type":"MIN_JURY_PER_PROJECT","parameters":{"min_count":2}}]}]}`;
}

function userPrompt(regulation, clauses) {
  let body = '';
  for (const c of clauses) {
    const line = `[${c.clause_no}]${c.heading ? ` ${c.heading}:` : ''} ${c.text}\n`;
    if (body.length + line.length > MAX_INPUT_CHARS) break;
    body += line;
  }
  return `Regulation: ${regulation.title} (version ${regulation.version})\n\nClauses:\n${body}`;
}

module.exports = { PROMPT_VERSION, systemPrompt, userPrompt };
