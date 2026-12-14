# Database

PostgreSQL schema of the Academic Assessment & Audit Management System.
The design is documented in `docs/sprint-1/WP-04_veritabani/`.

```
database/
  migrations/   Versioned schema changes, applied in file-name order
  seeds/        Reference data (criteria) and demo data for development
  scripts/      migrate.ps1 - the single entry point for schema changes
```

## Requirements

- PostgreSQL 14 or later (developed and tested on 17)
- `psql` available on `PATH` (Windows: `C:\Program Files\PostgreSQL\17\bin`)

## First-time setup

Run once as the `postgres` superuser. The application never connects as
superuser; it uses its own role that owns only this database
(ISO/IEC 27001:2022 – A 8.2).

```powershell
psql -U postgres -c "CREATE ROLE aams_app LOGIN PASSWORD '<choose-a-password>';"
psql -U postgres -c "CREATE DATABASE academic_assessment OWNER aams_app ENCODING 'UTF8';"
```

Then, from the repository root:

```powershell
.\database\scripts\migrate.ps1 -WithSeed
```

If PowerShell blocks the script, allow local scripts for the current session:
`Set-ExecutionPolicy -Scope Process Bypass`

## Daily use

- Pull the latest `main`, then run `.\database\scripts\migrate.ps1`.
  Only migrations that are not yet recorded in `schema_migrations` are applied.
- **Never edit a migration that is already on `main`.** To change the schema,
  add a new file with the next number, e.g. `002_add_audit_log.sql`.
- Seed files are idempotent and can be re-run at any time.

## Integrity rules enforced by the database

| Rule | Mechanism |
|---|---|
| Role is Admin, Jury, Student or Auditor | `CHECK` on `users.role` |
| Only local Admin accounts store a password hash | `CHECK users_password_only_for_admin` |
| Score between 0 and 100 | `CHECK` on `evaluations.score` |
| Each jury scores each student once per criterion | `UNIQUE (jury_id, project_id, student_id, criteria_id)` |
| Only a jury member assigned to the project can score it | FK `evaluations_jury_assigned` → `jury_assignments` |
| Only a member of the project can be scored | FK `evaluations_student_is_member` → `project_members` |
| Criterion weight between 0 and 1 | `CHECK` on `criteria.weight` |
| Weights of all criteria sum to 1.0 | Deferred constraint trigger `trg_criteria_weight_total` (checked at `COMMIT`) |
| Audit log entries cannot be changed or deleted | Triggers reject `UPDATE`, `DELETE`, `TRUNCATE` on `audit_log` |
| Tampering with the audit log is detectable | SHA-256 hash chain; `SELECT verify_audit_chain();` returns the first broken entry or `NULL` |
| Every evaluation change is logged, even outside the API | Trigger `trg_evaluations_audit` on `evaluations` |
| Submitted scores cannot be changed or deleted (Submit-and-Lock) | Trigger `trg_evaluations_submit_lock`; only an approved unlock request reopens them |
| One open unlock request per jury member and student | Partial unique index `uq_unlock_requests_pending` |
| Published results cannot be changed | Trigger `trg_final_results_published` |
| A regulation version is uploaded once | `UNIQUE (title, version)` on `regulations` |
| An audit question belongs to a clause of its own regulation | Trigger `trg_audit_questions_clause` |
| An automatic question always names its check | `CHECK audit_questions_auto_has_check` |
| Approved question sets cannot be changed | Trigger `trg_audit_questions_frozen` |
| An audit uses only an approved question set | Trigger `trg_audits_question_set` |
| Audit answers belong to the audit's questions and change only while it is In Progress | Trigger `trg_audit_answers_rules` |
| Audit dates follow its status (Planned → In Progress → Completed → Closed) | `CHECK audits_dates_follow_status` |
| CAPA states follow Open → In Progress → Completed → Verified / Reopened; verified tasks are frozen | Trigger `trg_capa_transition` |
| A started CAPA task has an owner and a due date | `CHECK capa_started_needs_owner` |
| An audit is closed only when all its CAPA tasks are verified | Trigger `trg_audits_close` |
| Evidence belongs to exactly one answer or one CAPA task | `CHECK evidence_single_target` |
| Deleting a project removes its members, assignments, evaluations and results | `ON DELETE CASCADE` |

## Reset (development only)

```powershell
psql -U postgres -c "DROP DATABASE academic_assessment;"
psql -U postgres -c "CREATE DATABASE academic_assessment OWNER aams_app ENCODING 'UTF8';"
.\database\scripts\migrate.ps1 -WithSeed
```
