-- =============================================================================
-- Migration 005 - Regulations and audit question sets (dynamic audit module)
--
-- Implements the data requirements of WP-09 for AUD-FR-01 ... AUD-FR-08:
--   regulations          uploaded regulation documents (versioned)
--   regulation_clauses   numbered clauses extracted from the text
--   question_sets        AI-generated audit structure for one regulation
--   audit_questions      verifiable questions, each linked to its clause
--
-- An approved question set is frozen: the database refuses any change to its
-- questions (AUD-FR-07). Auditors get their own role.
-- ISO/IEC/IEEE 29148 · ISO 19011 · ISO/IEC 25010 - Traceability
-- =============================================================================

-- New role for people who review question sets and conduct audits.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('Admin', 'Jury', 'Student', 'Auditor'));

CREATE TABLE regulations (
    regulation_id   SERIAL        PRIMARY KEY,
    title           VARCHAR(200)  NOT NULL,
    version         VARCHAR(50)   NOT NULL,
    effective_date  DATE,
    original_name   VARCHAR(200)  NOT NULL,
    stored_name     VARCHAR(60)   NOT NULL UNIQUE,
    mime_type       VARCHAR(50)   NOT NULL,
    size_bytes      INT           NOT NULL CHECK (size_bytes > 0),
    sha256          CHAR(64)      NOT NULL,
    uploaded_by     INT           REFERENCES users (user_id) ON DELETE SET NULL,
    uploaded_at     TIMESTAMP     NOT NULL DEFAULT NOW(),
    UNIQUE (title, version)
);

CREATE TABLE regulation_clauses (
    clause_id       SERIAL        PRIMARY KEY,
    regulation_id   INT           NOT NULL REFERENCES regulations (regulation_id) ON DELETE CASCADE,
    position        INT           NOT NULL CHECK (position > 0),
    clause_no       VARCHAR(30)   NOT NULL,
    heading         VARCHAR(300),
    text            TEXT          NOT NULL CHECK (char_length(text) > 0),
    UNIQUE (regulation_id, position),
    UNIQUE (regulation_id, clause_no)
);

CREATE TABLE question_sets (
    question_set_id SERIAL        PRIMARY KEY,
    regulation_id   INT           NOT NULL REFERENCES regulations (regulation_id) ON DELETE CASCADE,
    status          VARCHAR(10)   NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Approved')),
    ai_provider     VARCHAR(40)   NOT NULL,
    ai_model        VARCHAR(100)  NOT NULL,
    prompt_version  VARCHAR(20)   NOT NULL,
    generated_by    INT           REFERENCES users (user_id) ON DELETE SET NULL,
    generated_at    TIMESTAMP     NOT NULL DEFAULT NOW(),
    approved_by     INT           REFERENCES users (user_id) ON DELETE SET NULL,
    approved_at     TIMESTAMP,
    CONSTRAINT question_sets_approval_complete
        CHECK ((status = 'Approved') = (approved_at IS NOT NULL))
);

CREATE TABLE audit_questions (
    question_id     SERIAL        PRIMARY KEY,
    question_set_id INT           NOT NULL REFERENCES question_sets (question_set_id) ON DELETE CASCADE,
    clause_id       INT           NOT NULL REFERENCES regulation_clauses (clause_id) ON DELETE CASCADE,
    section         VARCHAR(200)  NOT NULL,
    position        INT           NOT NULL CHECK (position > 0),
    text            TEXT          NOT NULL CHECK (char_length(text) BETWEEN 10 AND 1000),
    mode            VARCHAR(6)    NOT NULL CHECK (mode IN ('auto', 'manual')),
    check_type      VARCHAR(40),
    parameters      JSONB         NOT NULL DEFAULT '{}'::jsonb,
    source          VARCHAR(8)    NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'auditor')),
    -- An automatic question always names the predefined check that answers it.
    CONSTRAINT audit_questions_auto_has_check
        CHECK ((mode = 'auto') = (check_type IS NOT NULL))
);

CREATE INDEX idx_clauses_regulation  ON regulation_clauses (regulation_id, position);
CREATE INDEX idx_question_sets_reg   ON question_sets (regulation_id);
CREATE INDEX idx_audit_questions_set ON audit_questions (question_set_id, position);

-- The clause of a question must belong to the regulation of its set.
CREATE FUNCTION check_question_clause() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1
                     FROM question_sets s
                     JOIN regulation_clauses c ON c.regulation_id = s.regulation_id
                    WHERE s.question_set_id = NEW.question_set_id
                      AND c.clause_id = NEW.clause_id) THEN
        RAISE EXCEPTION 'Clause % does not belong to the regulation of question set %',
            NEW.clause_id, NEW.question_set_id USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audit_questions_clause
    BEFORE INSERT OR UPDATE ON audit_questions
    FOR EACH ROW EXECUTE FUNCTION check_question_clause();

-- Approved question sets are frozen (AUD-FR-07).
CREATE FUNCTION protect_approved_question_set() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_set INT := CASE WHEN TG_OP = 'DELETE' THEN OLD.question_set_id ELSE NEW.question_set_id END;
BEGIN
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
        RETURN OLD;                                       -- cascading delete
    END IF;
    IF EXISTS (SELECT 1 FROM question_sets WHERE question_set_id = v_set AND status = 'Approved') THEN
        RAISE EXCEPTION 'Question set % is approved and cannot be changed', v_set
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_audit_questions_frozen
    BEFORE INSERT OR UPDATE OR DELETE ON audit_questions
    FOR EACH ROW EXECUTE FUNCTION protect_approved_question_set();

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
    'QUESTION_SET_APPROVED'));
