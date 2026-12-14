-- =============================================================================
-- Migration 008 - Evidence files (AUD-FR-11, AUD-FR-16)
--
-- Evidence is attached either to an audit answer (the auditor's proof for a
-- manual question) or to a CAPA task (the owner's proof that the action was
-- carried out). Files are stored under generated names outside the web root
-- (AUD-NFR-01); this table keeps the original name and the SHA-256 hash.
-- =============================================================================

CREATE TABLE evidence_files (
    evidence_id    SERIAL        PRIMARY KEY,
    audit_id       INT           REFERENCES audits (audit_id) ON DELETE CASCADE,
    question_id    INT           REFERENCES audit_questions (question_id) ON DELETE RESTRICT,
    capa_id        INT           REFERENCES corrective_actions (capa_id) ON DELETE CASCADE,
    original_name  VARCHAR(200)  NOT NULL,
    stored_name    VARCHAR(60)   NOT NULL UNIQUE,
    mime_type      VARCHAR(50)   NOT NULL,
    size_bytes     INT           NOT NULL CHECK (size_bytes > 0),
    sha256         CHAR(64)      NOT NULL,
    uploaded_by    INT           REFERENCES users (user_id) ON DELETE SET NULL,
    uploaded_at    TIMESTAMP     NOT NULL DEFAULT NOW(),
    -- Exactly one target: an answer (audit + question) or a CAPA task.
    CONSTRAINT evidence_single_target CHECK (
        (capa_id IS NULL AND audit_id IS NOT NULL AND question_id IS NOT NULL) OR
        (capa_id IS NOT NULL AND audit_id IS NULL AND question_id IS NULL))
);

CREATE INDEX idx_evidence_answer ON evidence_files (audit_id, question_id);
CREATE INDEX idx_evidence_capa   ON evidence_files (capa_id);

-- Audit log: new actions
ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check CHECK (action IN (
    'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'ACCESS_DENIED',
    'EVALUATION_CREATE', 'EVALUATION_UPDATE', 'EVALUATION_SUBMIT', 'EVALUATION_UNLOCK',
    'UNLOCK_REQUESTED', 'UNLOCK_APPROVED', 'UNLOCK_REJECTED',
    'RESULTS_CALCULATED', 'RESULTS_PUBLISHED',
    'USER_CREATED', 'USER_UPDATED',
    'PROJECT_CREATED', 'PROJECT_UPDATED', 'PROJECT_DELETED',
    'PROJECT_MEMBERS_CHANGED', 'JURY_ASSIGNMENTS_CHANGED',
    'REPORT_GENERATED',
    'REGULATION_UPLOADED', 'QUESTION_SET_GENERATED', 'QUESTION_SET_UPDATED',
    'QUESTION_SET_APPROVED',
    'AUDIT_CREATED', 'AUDIT_STARTED', 'AUDIT_CHECKS_RUN', 'AUDIT_ANSWER_RECORDED',
    'AUDIT_COMPLETED', 'AUDIT_CLOSED',
    'FINDING_CREATED', 'FINDING_UPDATED',
    'CAPA_CREATED', 'CAPA_UPDATED', 'CAPA_STATE_CHANGED',
    'EVIDENCE_UPLOADED', 'AUDIT_REPORT_GENERATED'));
