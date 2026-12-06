'use strict';

/** User roles known to the system (users.role CHECK constraint). */
const ROLES = Object.freeze(['Admin', 'Jury', 'Student', 'Auditor']);

module.exports = { ROLES };
