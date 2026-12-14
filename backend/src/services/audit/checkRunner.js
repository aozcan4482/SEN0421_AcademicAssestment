'use strict';

/**
 * Executes the automatic checks of the catalogue (AUD-FR-10).
 *
 * Every check is a fixed, parameterised query written here; the AI only
 * chose the check type and its parameters (AUD-NFR-03). A check looks at
 * the projects in the audit scope - projects whose exam date falls inside
 * the audit period - and returns:
 *   result   compliant | nonconforming | not_applicable (empty scope)
 *   details  what was evaluated and which records violate the rule,
 *            identified by ids only (no names or scores)
 */
const { CHECK_TYPES } = require('./checkCatalog');

const SCOPE = `SELECT project_id, exam_datetime FROM projects
                WHERE exam_datetime::date BETWEEN $1::date AND $2::date`;

const CHECKS = {
  async MIN_JURY_PER_PROJECT(client, scope, { min_count: minCount }) {
    const { rows } = await client.query(
      `WITH scope AS (${SCOPE})
       SELECT s.project_id, COUNT(ja.jury_id)::int AS jury_count
         FROM scope s LEFT JOIN jury_assignments ja USING (project_id)
        GROUP BY s.project_id ORDER BY s.project_id`,
      scope
    );
    return {
      evaluated: rows.length,
      violations: rows
        .filter((r) => r.jury_count < minCount)
        .map((r) => ({ project_id: r.project_id, jury_count: r.jury_count })),
    };
  },

  async SUBMISSION_DEADLINE(client, scope, { days_after_exam: days }) {
    const { rows } = await client.query(
      `WITH scope AS (${SCOPE})
       SELECT s.project_id, e.jury_id,
              COUNT(*) FILTER (WHERE NOT e.is_submitted)::int AS not_submitted,
              COUNT(*) FILTER (WHERE e.submitted_at > s.exam_datetime + make_interval(days => $3))::int AS late
         FROM scope s JOIN jury_assignments ja USING (project_id)
         LEFT JOIN evaluations e ON e.project_id = s.project_id AND e.jury_id = ja.jury_id
        GROUP BY s.project_id, e.jury_id
        ORDER BY s.project_id, e.jury_id`,
      [...scope, days]
    );
    const { rows: deadlinePassed } = await client.query(
      `WITH scope AS (${SCOPE})
       SELECT s.project_id, ja.jury_id
         FROM scope s JOIN jury_assignments ja USING (project_id)
        WHERE NOT ja.is_completed AND s.exam_datetime + make_interval(days => $3) < NOW()
        ORDER BY 1, 2`,
      [...scope, days]
    );
    const violations = [
      ...rows
        .filter((r) => r.late > 0)
        .map((r) => ({ project_id: r.project_id, jury_id: r.jury_id, late_scores: r.late })),
      ...deadlinePassed.map((r) => ({
        project_id: r.project_id,
        jury_id: r.jury_id,
        not_submitted: true,
      })),
    ];
    return { evaluated: rows.length, violations };
  },

  async ALL_STUDENTS_SCORED(client, scope) {
    const { rows } = await client.query(
      `WITH scope AS (${SCOPE}),
            expected AS (
              SELECT s.project_id, ja.jury_id, pm.student_id, c.criteria_id
                FROM scope s
                JOIN jury_assignments ja USING (project_id)
                JOIN project_members pm USING (project_id)
               CROSS JOIN criteria c)
       SELECT x.project_id, x.jury_id, x.student_id,
              COUNT(*)::int AS expected,
              COUNT(e.evaluation_id) FILTER (WHERE e.is_submitted)::int AS submitted
         FROM expected x
         LEFT JOIN evaluations e
                ON e.project_id = x.project_id AND e.jury_id = x.jury_id
               AND e.student_id = x.student_id AND e.criteria_id = x.criteria_id
        GROUP BY x.project_id, x.jury_id, x.student_id
        ORDER BY 1, 2, 3`,
      scope
    );
    return {
      evaluated: rows.length,
      violations: rows
        .filter((r) => r.submitted < r.expected)
        .map(({ project_id, jury_id, student_id, expected, submitted }) => ({
          project_id,
          jury_id,
          student_id,
          missing_scores: expected - submitted,
        })),
    };
  },

  async ADVISOR_NOT_JURY(client, scope) {
    const { rows } = await client.query(
      `WITH scope AS (${SCOPE})
       SELECT s.project_id, p.advisor_id,
              EXISTS (SELECT 1 FROM jury_assignments ja
                       WHERE ja.project_id = s.project_id AND ja.jury_id = p.advisor_id) AS advisor_is_jury
         FROM scope s JOIN projects p USING (project_id)
        ORDER BY s.project_id`,
      scope
    );
    return {
      evaluated: rows.length,
      violations: rows
        .filter((r) => r.advisor_is_jury)
        .map((r) => ({ project_id: r.project_id, advisor_id: r.advisor_id })),
    };
  },

  async SCORE_CHANGES_LOGGED(client, scope) {
    // Every reopening of submitted scores must point to an approved request.
    const { rows } = await client.query(
      `WITH scope AS (${SCOPE})
       SELECT l.audit_id AS log_id, l.project_id, ur.status AS request_status
         FROM audit_log l
         JOIN scope s ON s.project_id = l.project_id
         LEFT JOIN unlock_requests ur
                ON ur.request_id = NULLIF(l.details ->> 'unlock_request_id', '')::int
        WHERE l.action = 'EVALUATION_UNLOCK'
        ORDER BY l.audit_id`,
      scope
    );
    const { rows: projects } = await client.query(
      `SELECT COUNT(*)::int AS n FROM (${SCOPE}) s`,
      scope
    );
    return {
      evaluated: projects[0].n,
      score_reopenings: rows.length,
      violations: rows
        .filter((r) => r.request_status !== 'Approved')
        .map((r) => ({ log_id: r.log_id, project_id: r.project_id })),
    };
  },

  async WEIGHTS_SUM_TO_ONE(client) {
    const { rows } = await client.query(
      'SELECT COUNT(*)::int AS n, COALESCE(SUM(weight), 0)::float AS total FROM criteria'
    );
    const { n, total } = rows[0];
    return {
      evaluated: n,
      weight_total: total,
      violations: Math.abs(total - 1) < 0.0005 ? [] : [{ weight_total: total }],
      global: true,
    };
  },
};

/**
 * @param {import('pg').PoolClient} client
 * @param {{ period_start: Date|string, period_end: Date|string }} audit
 * @param {{ check_type: string, parameters: object }} question
 */
async function runCheck(client, audit, question) {
  const check = CHECKS[question.check_type];
  if (!check || !CHECK_TYPES[question.check_type]) {
    throw new Error(`Unknown check type ${question.check_type}`);
  }
  const scope = [audit.period_start, audit.period_end];
  const { global, ...details } = await check(client, scope, question.parameters || {});
  let result = details.violations.length > 0 ? 'nonconforming' : 'compliant';
  if (!global && details.evaluated === 0) result = 'not_applicable';
  return {
    result,
    details: { ...details, check_type: question.check_type, parameters: question.parameters },
  };
}

module.exports = { runCheck, CHECKS };
