'use strict';

/**
 * Catalogue of automatic audit checks (WP-09, section 7).
 *
 * The AI may only choose one of these types and fill in its parameters; it
 * never writes queries itself (AUD-NFR-03). Each check is answered from data
 * the platform already holds (assignments, scores, submission times, audit
 * log). Execution of the checks is implemented with audit execution.
 */
const CHECK_TYPES = Object.freeze({
  MIN_JURY_PER_PROJECT: {
    description: 'Every project has at least the given number of assigned jury members.',
    parameters: { min_count: { type: 'integer', required: true, min: 1, max: 10 } },
  },
  SUBMISSION_DEADLINE: {
    description: 'All scores were submitted within the given number of days after the exam.',
    parameters: { days_after_exam: { type: 'integer', required: true, min: 0, max: 60 } },
  },
  ALL_STUDENTS_SCORED: {
    description: 'Every team member was scored individually by every assigned jury member.',
    parameters: {},
  },
  ADVISOR_NOT_JURY: {
    description: 'No advisor is a jury member of their own project.',
    parameters: {},
  },
  SCORE_CHANGES_LOGGED: {
    description: 'Every change to submitted scores is backed by an approved unlock request.',
    parameters: {},
  },
  WEIGHTS_SUM_TO_ONE: {
    description: 'The weights of the evaluation criteria add up to 100%.',
    parameters: {},
  },
});

function listCheckTypes() {
  return Object.entries(CHECK_TYPES).map(([type, def]) => ({
    check_type: type,
    description: def.description,
    parameters: def.parameters,
  }));
}

module.exports = { CHECK_TYPES, listCheckTypes };
