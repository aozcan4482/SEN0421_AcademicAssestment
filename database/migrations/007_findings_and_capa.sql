-- =============================================================================
-- Migration 007 - Findings and corrective / preventive actions (DÖF, CAPA)
-- (dynamic audit module, AUD-FR-12, AUD-FR-14 ... 18)
--
--   findings            one per nonconforming answer of a completed audit
--   corrective_actions  CAPA tasks of a finding, with owner, due date, state
--   capa_updates        progress notes and state changes of a task
--
-- Rules kept by the database:
--   - CAPA states follow  Open -> In Progress -> Completed -> Verified,
--     Completed -> Reopened -> In Progress  (AUD-FR-15);
--   - a task cannot be started without an owner and a due date;
--   - an audit can be closed only when all its CAPA tasks are Verified
--     (AUD-FR-18).
-- ISO 9001 - 10.2 Nonconformity and corrective action · ISO 19011 - 6.6
-- =============================================================================

CREATE TABLE findings (
    finding_id   SERIAL        PRIMARY KEY,
    audit_id     INT           NOT NULL REFERENCES audits (audit_id) ON DELETE CASCADE,
    question_id  INT           NOT NULL REFERENCES audit_questions (question_id) ON DELETE RESTRICT,
    clause_id    INT           NOT NULL REFERENCES regulation_clauses (clause_id) ON DELETE RESTRICT,
    severity     VARCHAR(12)   NOT NULL DEFAULT 'minor'
                 CHECK (severity IN ('major', 'minor', 'observation')),
    description  TEXT          NOT NULL CHECK (char_length(description) BETWEEN 5 AND 2000),
    created_at   TIMESTAMP     NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMP     NOT NULL DEFAULT NOW(),
    UNIQUE (audit_id, question_id)
);

CREATE TABLE corrective_actions (
    capa_id        SERIAL        PRIMARY KEY,
    finding_id     INT           NOT NULL REFERENCES findings (finding_id) ON DELETE CASCADE,
    root_cause     TEXT          NOT NULL CHECK (char_length(root_cause) BETWEEN 5 AND 2000),
    action         TEXT          NOT NULL CHECK (char_length(action) BETWEEN 5 AND 2000),
    suggested_by   VARCHAR(40)   NOT NULL,             -- AI provider or 'template'
    owner_id       INT           REFERENCES users (user_id) ON DELETE SET NULL,
    due_date       DATE,
    state          VARCHAR(12)   NOT NULL DEFAULT 'Open'
                   CHECK (state IN ('Open', 'In Progress', 'Completed', 'Verified', 'Reopened')),
    created_at     TIMESTAMP     NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMP     NOT NULL DEFAULT NOW(),
    verified_by    INT           REFERENCES users (user_id) ON DELETE SET NULL,
    verified_at    TIMESTAMP,
    CONSTRAINT capa_started_needs_owner CHECK (
        state IN ('Open') OR (owner_id IS NOT NULL AND due_date IS NOT NULL)),
    CONSTRAINT capa_verified_complete CHECK ((state = 'Verified') = (verified_at IS NOT NULL))
);

CREATE TABLE capa_updates (
    update_id    SERIAL        PRIMARY KEY,
    capa_id      INT           NOT NULL REFERENCES corrective_actions (capa_id) ON DELETE CASCADE,
    author_id    INT           REFERENCES users (user_id) ON DELETE SET NULL,
    note         TEXT          NOT NULL CHECK (char_length(note) BETWEEN 1 AND 2000),
    state_from   VARCHAR(12),
    state_to     VARCHAR(12),
    created_at   TIMESTAMP     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_findings_audit      ON findings (audit_id);
CREATE INDEX idx_capa_finding        ON corrective_actions (finding_id);
CREATE INDEX idx_capa_owner_due      ON corrective_actions (owner_id, due_date) WHERE state <> 'Verified';
CREATE INDEX idx_capa_updates_capa   ON capa_updates (capa_id, created_at);

-- Allowed CAPA state changes (AUD-FR-15).
CREATE FUNCTION check_capa_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.state = OLD.state THEN
        IF OLD.state = 'Verified' AND (NEW.root_cause, NEW.action, NEW.owner_id, NEW.due_date)
               IS DISTINCT FROM (OLD.root_cause, OLD.action, OLD.owner_id, OLD.due_date) THEN
            RAISE EXCEPTION 'CAPA task % is verified and cannot be changed', OLD.capa_id
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN NEW;
    END IF;
    IF NOT ((OLD.state, NEW.state) IN (('Open', 'In Progress'), ('In Progress', 'Completed'),
                                      ('Completed', 'Verified'), ('Completed', 'Reopened'),
                                      ('Reopened', 'In Progress'))) THEN
        RAISE EXCEPTION 'CAPA task % cannot move from % to %', OLD.capa_id, OLD.state, NEW.state
            USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_capa_transition
    BEFORE UPDATE ON corrective_actions
    FOR EACH ROW EXECUTE FUNCTION check_capa_transition();

-- An audit is closed only when every CAPA task of its findings is verified.
CREATE FUNCTION check_audit_close() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
        IF OLD.status <> 'Completed' THEN
            RAISE EXCEPTION 'Only a completed audit can be closed' USING ERRCODE = 'check_violation';
        END IF;
        IF EXISTS (SELECT 1 FROM corrective_actions ca
                     JOIN findings f USING (finding_id)
                    WHERE f.audit_id = NEW.audit_id AND ca.state <> 'Verified') THEN
            RAISE EXCEPTION 'Audit % has CAPA tasks that are not verified', NEW.audit_id
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audits_close
    BEFORE UPDATE OF status ON audits
    FOR EACH ROW EXECUTE FUNCTION check_audit_close();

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
    'CAPA_CREATED', 'CAPA_UPDATED', 'CAPA_STATE_CHANGED'));
