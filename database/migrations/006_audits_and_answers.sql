-- =============================================================================
-- Migration 006 - Audit execution (dynamic audit module, AUD-FR-09 ... 11)
--
--   audits         one audit of a regulation version, with scope and auditor
--   audit_answers  one answer per question: automatic check result or the
--                  auditor's manual answer
--
-- Rules kept by the database:
--   - an audit can only use an approved question set (AUD-FR-07);
--   - an answer must belong to a question of the audit's question set
--     (AUD-NFR-04 traceability);
--   - answers can only change while the audit is In Progress.
-- ISO 19011 - 6.4 Conducting the audit · ISO/IEC 25010 - Integrity
-- =============================================================================

CREATE TABLE audits (
    audit_id         SERIAL        PRIMARY KEY,
    title            VARCHAR(200)  NOT NULL,
    question_set_id  INT           NOT NULL REFERENCES question_sets (question_set_id) ON DELETE RESTRICT,
    auditor_id       INT           NOT NULL REFERENCES users (user_id) ON DELETE RESTRICT,
    period_start     DATE          NOT NULL,
    period_end       DATE          NOT NULL,
    planned_date     DATE,
    status           VARCHAR(12)   NOT NULL DEFAULT 'Planned'
                     CHECK (status IN ('Planned', 'In Progress', 'Completed', 'Closed')),
    compliance_rate  NUMERIC(5, 2) CHECK (compliance_rate BETWEEN 0 AND 100),
    created_by       INT           REFERENCES users (user_id) ON DELETE SET NULL,
    created_at       TIMESTAMP     NOT NULL DEFAULT NOW(),
    started_at       TIMESTAMP,
    completed_at     TIMESTAMP,
    closed_at        TIMESTAMP,
    CONSTRAINT audits_period_valid CHECK (period_end >= period_start),
    CONSTRAINT audits_dates_follow_status CHECK (
        (status = 'Planned'     AND started_at IS NULL AND completed_at IS NULL AND closed_at IS NULL) OR
        (status = 'In Progress' AND started_at IS NOT NULL AND completed_at IS NULL AND closed_at IS NULL) OR
        (status = 'Completed'   AND started_at IS NOT NULL AND completed_at IS NOT NULL AND closed_at IS NULL) OR
        (status = 'Closed'      AND started_at IS NOT NULL AND completed_at IS NOT NULL AND closed_at IS NOT NULL))
);

CREATE TABLE audit_answers (
    answer_id    SERIAL       PRIMARY KEY,
    audit_id     INT          NOT NULL REFERENCES audits (audit_id) ON DELETE CASCADE,
    question_id  INT          NOT NULL REFERENCES audit_questions (question_id) ON DELETE RESTRICT,
    result       VARCHAR(16)  NOT NULL CHECK (result IN ('compliant', 'nonconforming', 'not_applicable')),
    source       VARCHAR(6)   NOT NULL CHECK (source IN ('auto', 'manual')),
    note         TEXT         CHECK (char_length(note) <= 2000),
    details      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    answered_by  INT          REFERENCES users (user_id) ON DELETE SET NULL,
    answered_at  TIMESTAMP    NOT NULL DEFAULT NOW(),
    UNIQUE (audit_id, question_id)
);

CREATE INDEX idx_audits_auditor        ON audits (auditor_id, status);
CREATE INDEX idx_audit_answers_audit   ON audit_answers (audit_id);

-- An audit can only be based on an approved question set.
CREATE FUNCTION check_audit_question_set() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM question_sets
                    WHERE question_set_id = NEW.question_set_id AND status = 'Approved') THEN
        RAISE EXCEPTION 'Question set % is not approved', NEW.question_set_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audits_question_set
    BEFORE INSERT OR UPDATE OF question_set_id ON audits
    FOR EACH ROW EXECUTE FUNCTION check_audit_question_set();

-- Answers belong to the audit's question set and change only during the audit.
CREATE FUNCTION check_audit_answer() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_audit INT := CASE WHEN TG_OP = 'DELETE' THEN OLD.audit_id ELSE NEW.audit_id END;
    v_status VARCHAR;
BEGIN
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
        RETURN OLD;                                       -- cascading delete of the audit
    END IF;
    SELECT status INTO v_status FROM audits WHERE audit_id = v_audit;
    IF v_status IS DISTINCT FROM 'In Progress' THEN
        RAISE EXCEPTION 'Answers of audit % can only change while it is In Progress', v_audit
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF TG_OP <> 'DELETE' AND NOT EXISTS (
        SELECT 1 FROM audits a
          JOIN audit_questions q ON q.question_set_id = a.question_set_id
         WHERE a.audit_id = NEW.audit_id AND q.question_id = NEW.question_id) THEN
        RAISE EXCEPTION 'Question % is not part of audit %', NEW.question_id, NEW.audit_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_audit_answers_rules
    BEFORE INSERT OR UPDATE OR DELETE ON audit_answers
    FOR EACH ROW EXECUTE FUNCTION check_audit_answer();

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
    'AUDIT_COMPLETED'));
