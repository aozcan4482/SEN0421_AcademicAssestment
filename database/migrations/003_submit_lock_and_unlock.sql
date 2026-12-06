-- =============================================================================
-- Migration 003 - Submit-and-Lock, unlock requests, result publication
--
--   * Submit-and-Lock: once a jury member submits a student's scores, the
--     database itself refuses any change to those rows. The only way back is
--     an unlock request approved by an administrator; the approval is passed
--     to the database for the current transaction and checked here.
--   * Unlock requests: a jury member asks, with a reason, to reopen the
--     submitted scores of one student; an administrator approves or rejects.
--   * Result publication: final results become visible to students only after
--     an administrator publishes them; published results cannot be changed.
--
-- ISO/IEC 25010 - Integrity · ISO/IEC 27001:2022 - A 8.3 Information access
-- restriction, A 8.15 Logging
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Unlock requests
-- -----------------------------------------------------------------------------
CREATE TABLE unlock_requests (
    request_id       SERIAL       PRIMARY KEY,
    jury_id          INT          NOT NULL,
    project_id       INT          NOT NULL,
    student_id       INT          NOT NULL,
    reason           TEXT         NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 10 AND 1000),
    status           VARCHAR(10)  NOT NULL DEFAULT 'Pending'
                     CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    requested_at     TIMESTAMP    NOT NULL DEFAULT NOW(),
    resolved_by      INT          REFERENCES users (user_id) ON DELETE SET NULL,
    resolved_at      TIMESTAMP,
    resolution_note  TEXT         CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
    applied_at       TIMESTAMP,

    CONSTRAINT unlock_requests_jury_assigned
        FOREIGN KEY (jury_id, project_id)
        REFERENCES jury_assignments (jury_id, project_id) ON DELETE CASCADE,
    CONSTRAINT unlock_requests_student_is_member
        FOREIGN KEY (project_id, student_id)
        REFERENCES project_members (project_id, student_id) ON DELETE CASCADE,
    -- A resolved request records who resolved it and when.
    CONSTRAINT unlock_requests_resolution_complete
        CHECK ((status = 'Pending') = (resolved_at IS NULL))
);

-- At most one open request per jury member and student.
CREATE UNIQUE INDEX uq_unlock_requests_pending
    ON unlock_requests (jury_id, project_id, student_id)
    WHERE status = 'Pending';
CREATE INDEX idx_unlock_requests_status ON unlock_requests (status, requested_at);

-- -----------------------------------------------------------------------------
-- Submit-and-Lock
-- A submitted evaluation row can change only through an approved, not yet
-- applied unlock request for the same jury member, project and student,
-- identified for the transaction with:
--   SELECT set_config('app.unlock_request_id', '<request_id>', true);
-- Even then, the only change allowed is reopening the row (is_submitted ->
-- FALSE); the scores themselves are edited afterwards as a normal draft.
-- Deleting a submitted row directly is refused; deletion through a cascade
-- (for example when a whole project is removed) is still possible.
-- -----------------------------------------------------------------------------
CREATE FUNCTION enforce_submit_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_request INT := NULLIF(current_setting('app.unlock_request_id', true), '')::INT;
BEGIN
    IF NOT OLD.is_submitted THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF pg_trigger_depth() > 1 THEN
            RETURN OLD;                                   -- cascading delete
        END IF;
        RAISE EXCEPTION 'Submitted evaluation % is locked and cannot be deleted', OLD.evaluation_id
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF v_request IS NOT NULL
       AND EXISTS (SELECT 1 FROM unlock_requests r
                    WHERE r.request_id = v_request
                      AND r.status = 'Approved'
                      AND r.applied_at IS NULL
                      AND r.jury_id = OLD.jury_id
                      AND r.project_id = OLD.project_id
                      AND r.student_id = OLD.student_id)
       AND NOT NEW.is_submitted
       AND NEW.score = OLD.score
       AND NEW.comment IS NOT DISTINCT FROM OLD.comment
       AND NEW.criteria_id = OLD.criteria_id
       AND NEW.jury_id = OLD.jury_id
       AND NEW.student_id = OLD.student_id
       AND NEW.project_id = OLD.project_id THEN
        NEW.submitted_at := NULL;
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Submitted evaluation % is locked; an approved unlock request is required', OLD.evaluation_id
        USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER trg_evaluations_submit_lock
    BEFORE UPDATE OR DELETE ON evaluations
    FOR EACH ROW EXECUTE FUNCTION enforce_submit_lock();

-- -----------------------------------------------------------------------------
-- Result publication
-- -----------------------------------------------------------------------------
ALTER TABLE projects
    ADD COLUMN results_published     BOOLEAN   NOT NULL DEFAULT FALSE,
    ADD COLUMN results_published_at  TIMESTAMP,
    ADD COLUMN results_published_by  INT       REFERENCES users (user_id) ON DELETE SET NULL,
    ADD CONSTRAINT projects_publication_complete
        CHECK (results_published = (results_published_at IS NOT NULL));

-- Published results are final: they cannot be inserted, changed or removed
-- (except by deleting the whole project).
CREATE FUNCTION protect_published_results() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_project INT := CASE WHEN TG_OP = 'DELETE' THEN OLD.project_id ELSE NEW.project_id END;
BEGIN
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
        RETURN OLD;
    END IF;
    IF EXISTS (SELECT 1 FROM projects WHERE project_id = v_project AND results_published) THEN
        RAISE EXCEPTION 'Results of project % are published and cannot be changed', v_project
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_final_results_published
    BEFORE INSERT OR UPDATE OR DELETE ON final_results
    FOR EACH ROW EXECUTE FUNCTION protect_published_results();

-- -----------------------------------------------------------------------------
-- Audit log: new actions
-- -----------------------------------------------------------------------------
ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check CHECK (action IN (
    'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'ACCESS_DENIED',
    'EVALUATION_CREATE', 'EVALUATION_UPDATE', 'EVALUATION_SUBMIT', 'EVALUATION_UNLOCK',
    'UNLOCK_REQUESTED', 'UNLOCK_APPROVED', 'UNLOCK_REJECTED',
    'RESULTS_CALCULATED', 'RESULTS_PUBLISHED'));

-- Reopening a submitted row is logged as its own action.
CREATE OR REPLACE FUNCTION log_evaluation_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_actor  INT := NULLIF(current_setting('app.current_user_id', true), '')::INT;
    v_action TEXT;
    v_old    JSONB;
    v_new    JSONB;
BEGIN
    v_new := jsonb_build_object(
        'score', NEW.score, 'comment', NEW.comment, 'is_submitted', NEW.is_submitted);

    IF TG_OP = 'INSERT' THEN
        v_action := CASE WHEN NEW.is_submitted THEN 'EVALUATION_SUBMIT' ELSE 'EVALUATION_CREATE' END;
    ELSE
        v_old := jsonb_build_object(
            'score', OLD.score, 'comment', OLD.comment, 'is_submitted', OLD.is_submitted);
        IF v_old = v_new THEN
            RETURN NEW;
        END IF;
        v_action := CASE
            WHEN NEW.is_submitted AND NOT OLD.is_submitted THEN 'EVALUATION_SUBMIT'
            WHEN OLD.is_submitted AND NOT NEW.is_submitted THEN 'EVALUATION_UNLOCK'
            ELSE 'EVALUATION_UPDATE'
        END;
    END IF;

    INSERT INTO audit_log (actor_user_id, action, entity_type, entity_id,
                           project_id, student_id, criteria_id,
                           old_value, new_value, details)
    VALUES (v_actor, v_action, 'evaluation', NEW.evaluation_id,
            NEW.project_id, NEW.student_id, NEW.criteria_id,
            v_old, v_new,
            jsonb_build_object(
                'jury_id', NEW.jury_id,
                'source', CASE WHEN v_actor IS NULL THEN 'direct_db' ELSE 'api' END,
                'unlock_request_id', NULLIF(current_setting('app.unlock_request_id', true), '')::INT));
    RETURN NEW;
END;
$$;
