-- =============================================================================
-- Migration 004 - Account status and administration audit actions
--
--   * Accounts are deactivated instead of deleted: a user's past evaluations
--     and audit entries keep pointing to an existing record, and a
--     deactivated account can no longer sign in.
--   * Administrative changes (users, projects, assignments, reports) get
--     their own audit actions.
-- ISO/IEC 27001:2022 - A 5.18 Access rights, A 8.15 Logging
-- =============================================================================

ALTER TABLE users
    ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check CHECK (action IN (
    'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'ACCESS_DENIED',
    'EVALUATION_CREATE', 'EVALUATION_UPDATE', 'EVALUATION_SUBMIT', 'EVALUATION_UNLOCK',
    'UNLOCK_REQUESTED', 'UNLOCK_APPROVED', 'UNLOCK_REJECTED',
    'RESULTS_CALCULATED', 'RESULTS_PUBLISHED',
    'USER_CREATED', 'USER_UPDATED',
    'PROJECT_CREATED', 'PROJECT_UPDATED', 'PROJECT_DELETED',
    'PROJECT_MEMBERS_CHANGED', 'JURY_ASSIGNMENTS_CHANGED',
    'REPORT_GENERATED'));
