# Backend (REST API)

Node.js / Express API of the Academic Assessment & Audit Management System.

## Structure

```
backend/
  src/
    server.js          Entry point: starts the HTTP server, graceful shutdown
    app.js             Builds the Express app (also used by tests)
    config/env.js      Reads and validates environment variables
    db/pool.js         PostgreSQL connection pool, query and transaction helpers
    routes/            URL -> controller mapping
    controllers/       HTTP layer: reads the request, sends the response
    repositories/      SQL only (parameterised queries)
    services/          Business rules (authentication, CATS client, audit)
    middleware/        Cross-cutting concerns: authentication, authorisation,
                       rate limiting, error handling
    utils/             Shared helpers (HttpError)
  scripts/             Maintenance commands (set-admin-password)
```

A request flows `route → controller → (service) → repository → database`.
Each layer has one responsibility, so new modules can be added as new files
without editing existing ones.

## Requirements

- Node.js 18 or later
- PostgreSQL with the schema applied (see `database/README.md`)

## Setup

```powershell
cd backend
npm install
copy .env.example .env      # then fill in DB_PASSWORD and JWT_SECRET
npm run dev                 # restarts automatically on file changes
```

`npm start` runs the server without auto-restart.

Generate a `JWT_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Set the administrator's local password (typed interactively, stored as a
bcrypt hash):

```powershell
npm run set-admin-password -- admin
```

## Authentication and authorisation

| Account                | Signs in with           | Notes                                                                                                                           |
| ---------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Admin                  | Local password (bcrypt) | Works even when CATS is unreachable                                                                                             |
| Jury, Student, Auditor | CATS credentials        | CATS password is forwarded once, never stored or logged. The user must also be registered in the system, which assigns the role |

A successful login returns a signed JWT. Send it on every protected request:
`Authorization: Bearer <token>`.

- `requireRole(...)` restricts a route to the given roles.
- `requireJuryAssignment()` lets a jury member act only on projects assigned
  to them.
- Failed logins are rate-limited per IP address (default 10 per 15 minutes).
- Logins, failed logins and denied requests are written to the immutable
  audit log; evaluation changes are logged by a database trigger.

**Development without CATS accounts:** set `CATS_MODE=mock` and
`CATS_MOCK_PASSWORD` in `.env`; every registered jury/student account then
signs in with that password. The server refuses to start in mock mode when
`NODE_ENV=production`.

## Endpoints

| Method | Path                                                                | Access          | Description                                                                        |
| ------ | ------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------- |
| GET    | `/api/health`                                                       | Public          | `200` if the API and database are up, `503` if not                                 |
| POST   | `/api/auth/login`                                                   | Public          | `{ username, password }` → `{ token, user }`                                       |
| GET    | `/api/auth/me`                                                      | Signed in       | Profile of the signed-in user                                                      |
| GET    | `/api/criteria`                                                     | Signed in       | Evaluation criteria and their weights                                              |
| GET    | `/api/jury/projects`                                                | Jury            | Projects assigned to the jury member, with member progress                         |
| GET    | `/api/jury/projects/:projectId`                                     | Jury (assigned) | Project, criteria and the jury member's own scores per student                     |
| PUT    | `/api/jury/projects/:projectId/students/:studentId/evaluation`      | Jury (assigned) | Save a student's scores as draft, or submit them with `"submit": true`             |
| POST   | `/api/jury/projects/:projectId/students/:studentId/unlock-requests` | Jury (assigned) | Ask to reopen submitted scores of a student (`{ reason }`, 10–1000 characters)     |
| GET    | `/api/jury/unlock-requests`                                         | Jury            | The jury member's own unlock requests                                              |
| GET    | `/api/admin/audit-log`                                              | Admin           | Audit entries, newest first (`?limit=&before=`)                                    |
| GET    | `/api/admin/audit-log/verify`                                       | Admin           | Recomputes the hash chain; `intact: false` reveals tampering                       |
| GET    | `/api/admin/projects/:projectId/results`                            | Admin           | Stored final results and publication status                                        |
| POST   | `/api/admin/projects/:projectId/results`                            | Admin           | Calculates and stores the weighted final scores (after all jury members submitted) |
| POST   | `/api/admin/projects/:projectId/results/publish`                    | Admin           | Publishes the results to students; published results are final                     |
| GET    | `/api/admin/unlock-requests`                                        | Admin           | Unlock requests, pending first (`?status=Pending\|Approved\|Rejected`)             |
| POST   | `/api/admin/unlock-requests/:requestId/approve`                     | Admin           | Approves and reopens the scores (`{ note? }`)                                      |
| POST   | `/api/admin/unlock-requests/:requestId/reject`                      | Admin           | Rejects; a note is required (`{ note }`)                                           |
| GET    | `/api/admin/users`                                                  | Admin           | Users (`?role=&q=&active=`)                                                        |
| POST   | `/api/admin/users`                                                  | Admin           | Registers a user: `{ cats_username, name, email?, role }` (no password is entered) |
| PATCH  | `/api/admin/users/:userId`                                          | Admin           | Changes name, e-mail, role or `is_active` (deactivation instead of deletion)       |
| GET    | `/api/admin/projects`                                               | Admin           | Projects with member, jury and pending-unlock counts                               |
| POST   | `/api/admin/projects`                                               | Admin           | Creates a project: `{ project_name, description?, advisor_id?, exam_datetime? }`   |
| GET    | `/api/admin/projects/:projectId`                                    | Admin           | Project with members and jury members                                              |
| PATCH  | `/api/admin/projects/:projectId`                                    | Admin           | Changes project details                                                            |
| DELETE | `/api/admin/projects/:projectId`                                    | Admin           | Deletes a project that has no evaluations                                          |
| PUT    | `/api/admin/projects/:projectId/members`                            | Admin           | Sets the team: `{ student_ids: [] }`                                               |
| PUT    | `/api/admin/projects/:projectId/juries`                             | Admin           | Sets the jury: `{ jury_ids: [] }`                                                  |
| GET    | `/api/admin/projects/:projectId/report.pdf`                         | Admin           | Evaluation report as PDF                                                           |
| GET    | `/api/student/results`                                              | Student         | The student's projects; the final score appears once results are published         |
| GET    | `/api/audit/check-types`                                            | Admin, Auditor  | Catalogue of automatic checks an audit question can use                            |
| POST   | `/api/audit/regulations`                                            | Admin, Auditor  | Uploads a regulation (multipart: `file`, `title`, `version`, `effective_date?`)    |
| GET    | `/api/audit/regulations`                                            | Admin, Auditor  | Regulations with clause and question-set counts                                    |
| GET    | `/api/audit/regulations/:regulationId`                              | Admin, Auditor  | Regulation, its numbered clauses and its question sets                             |
| GET    | `/api/audit/regulations/:regulationId/file`                         | Admin, Auditor  | Downloads the original document                                                    |
| POST   | `/api/audit/regulations/:regulationId/question-sets`                | Admin, Auditor  | Generates a draft audit question set with the configured AI provider               |
| GET    | `/api/audit/question-sets/:setId`                                   | Admin, Auditor  | Question set with its questions and their source clauses                           |
| POST   | `/api/audit/question-sets/:setId/questions`                         | Admin, Auditor  | Adds a question to a draft set                                                     |
| PATCH  | `/api/audit/question-sets/:setId/questions/:questionId`             | Admin, Auditor  | Edits a question of a draft set (text, section, clause, mode, check, parameters)   |
| DELETE | `/api/audit/question-sets/:setId/questions/:questionId`             | Admin, Auditor  | Removes a question from a draft set                                                |
| POST   | `/api/audit/question-sets/:setId/approve`                           | Admin, Auditor  | Approves the set; an approved set can no longer be changed                         |
| GET    | `/api/audit/question-sets?status=`                                  | Admin, Auditor  | Question sets (e.g. `Approved` ones, to plan an audit)                             |
| POST   | `/api/audits`                                                       | Admin           | Plans an audit: approved question set, auditor, period (`period_start/end`)        |
| GET    | `/api/audits`                                                       | Admin, Auditor  | Audits with progress; auditors see only their own                                  |
| GET    | `/api/audits/:auditId`                                              | Admin, Auditor  | Audit, questions with answers and a summary (compliance rate)                      |
| POST   | `/api/audits/:auditId/start`                                        | Auditor (own)   | Planned → In Progress                                                              |
| POST   | `/api/audits/:auditId/run-checks`                                   | Auditor (own)   | Runs every automatic check on the projects in scope and stores the results         |
| PUT    | `/api/audits/:auditId/answers/:questionId`                          | Auditor (own)   | Answers a manual question: `compliant`, `nonconforming`, `not_applicable`, note    |
| POST   | `/api/audits/:auditId/complete`                                     | Auditor (own)   | In Progress → Completed; every question must be answered                           |
| GET    | `/api/audits/:auditId/findings`                                     | Admin, Auditor  | Findings of the audit with their CAPA tasks                                        |
| PATCH  | `/api/audits/findings/:findingId`                                   | Auditor (own)   | Changes severity (`major`, `minor`, `observation`) or description                  |
| POST   | `/api/audits/:auditId/close`                                        | Auditor (own)   | Completed → Closed; every CAPA task must be Verified                               |
| GET    | `/api/capa?mine=&overdue=&state=`                                   | Admin, Auditor  | CAPA tasks with `overdue` / `due_soon` flags; auditors see their audits' tasks     |
| GET    | `/api/capa/:capaId`                                                 | Admin, Auditor  | Task with its progress notes                                                       |
| PATCH  | `/api/capa/:capaId`                                                 | Admin, Auditor  | Edits root cause, action, owner (an administrator) and due date                    |
| POST   | `/api/capa/:capaId/progress`                                        | Owner           | Progress note, optionally `state`: `In Progress` or `Completed`                    |
| POST   | `/api/capa/:capaId/verify` · `/reopen`                              | Auditor (own)   | Verifies or reopens a completed task (note required)                               |
| POST   | `/api/audits/:auditId/answers/:questionId/evidence`                 | Auditor (own)   | Attaches an evidence file (PDF/TXT, multipart `file`) to an answer                 |
| POST   | `/api/capa/:capaId/evidence`                                        | Owner, Auditor  | Attaches proof of the action to a CAPA task                                        |
| GET    | `/api/audits/evidence/:evidenceId`                                  | Admin, Auditor  | Downloads an evidence file                                                         |
| GET    | `/api/audits/:auditId/report.pdf`                                   | Admin, Auditor  | Audit report: questions, answers, findings, CAPA tasks, compliance rate            |

### Score entry

```json
PUT /api/jury/projects/1/students/4/evaluation
{
  "scores": [
    { "criteria_id": 1, "score": 85, "comment": "Solid architecture" },
    { "criteria_id": 2, "score": 90 }
  ],
  "submit": false
}
```

- Scores are whole numbers from 0 to 100; each student is scored individually.
- Drafts can be saved repeatedly. Submitting requires a score for every
  criterion; submitted scores are locked (`409 Conflict` on further changes).
- When a jury member has submitted every student, their assignment is marked
  completed; when all assigned jury members have completed, the project
  status becomes `Completed`.

Errors are always returned as `{ "error": "<message>" }`. Internal details
(SQL errors, stack traces) are logged on the server and never sent to the client.

## Quick check

```powershell
curl http://localhost:3000/api/health
```

## Submit-and-Lock and unlock requests

Submitted scores are locked **by the database**: any change to a submitted
row is refused unless the transaction carries an approved, not yet used
unlock request for the same jury member, project and student
(`app.unlock_request_id`). Even then the only allowed change is reopening the
row; the scores are edited afterwards as a normal draft and submitted again.

1. The jury member asks for an unlock with a reason.
2. An administrator approves or rejects it.
3. On approval the student's scores are reopened for that jury member.

Every step is written to the audit log (`UNLOCK_REQUESTED`, `UNLOCK_APPROVED`
/ `UNLOCK_REJECTED`, `EVALUATION_UNLOCK`). No request can be made once the
project's results are published.

## Administration rules

- Jury and student accounts are registered with their CATS username; no
  password is ever entered for them. Admin passwords are set with
  `npm run set-admin-password`.
- Accounts are **deactivated, not deleted**; a deactivated account cannot
  sign in. An administrator cannot deactivate or demote their own account.
- A user's role cannot change while they belong to a project.
- Team members must be active Student accounts; jury members and advisors
  active Jury accounts.
- A project with evaluations cannot be deleted, and a student or jury member
  who already has scores cannot be removed from it. Nothing changes after
  the results are published.
- Every administrative change is audited (`USER_CREATED`, `USER_UPDATED`,
  `PROJECT_*`, `PROJECT_MEMBERS_CHANGED`, `JURY_ASSIGNMENTS_CHANGED`,
  `REPORT_GENERATED`).

The PDF report shows the rubric, every jury member's scores per student,
weighted totals, final results, publication status and whether the audit
chain was intact at generation time. It uses the bundled DejaVu Sans font
(`assets/fonts`, free licence included) so Turkish characters print
correctly.

## Input validation

Every endpoint validates its input before any business logic runs
(`src/middleware/validate.js`, rules in `src/utils/schema.js`):

- URL ids must be positive whole numbers; text fields have length limits and
  may not contain control characters; scores must be whole numbers 0–100.
- Request bodies are **strict**: a field the endpoint does not expect (for
  example `is_submitted` or `role`) is refused, so clients cannot change
  columns they are not meant to (mass assignment).
- Errors return `400` with `{ "error": "...", "details": [ ... ] }`.

## File uploads

`src/middleware/upload.js` accepts one PDF or plain-text file per request,
at most `UPLOAD_MAX_MB` (default 10 MB). The **content** is checked, not only
the name: a PDF must start with `%PDF-`, a text file must be valid UTF-8
without binary bytes, so a renamed executable is rejected with `415`.
Files are stored by `src/services/fileStorage.js` in `UPLOAD_DIR` (default
`backend/storage/uploads`, ignored by Git) under a random UUID name with
owner-only permissions; the original file name is never used in a path.

## Regulations and audit question sets

1. **Upload.** A regulation (PDF or UTF-8 text) is uploaded with a title and
   version. Its text is extracted - PDFs in a separate child process with a
   time limit - and split into numbered clauses (`MADDE 3`, `Madde 3-`,
   `Article 3`; paragraphs when there are no markers). Each title + version
   pair is unique, so earlier versions stay available.
2. **Generate.** The clauses are sent to the configured AI provider, which
   returns sections of yes/no audit questions. Every question names its source
   clause. A question is **automatic** when one of the predefined checks in
   `services/audit/checkCatalog.js` can answer it from system data, otherwise
   **manual** (the auditor collects evidence).
3. **Review.** While the set is a Draft, auditors edit, add and remove
   questions. Every change is logged with its old and new values.
4. **Approve.** Approval freezes the set; the database refuses further changes.

The AI output is treated as untrusted: questions that name an unknown clause
are dropped, an unknown check type or invalid parameters turn a question into
a manual one, and the model never produces queries - it can only choose a
check from the catalogue. Only the regulation text is sent, never personal data.

| `AI_PROVIDER`       | Cost                         | Settings                                                                                         |
| ------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `mock` (default)    | Free, offline                | None. Rule-based generator used for development, tests and CI                                    |
| `gemini`            | Free tier (Google AI Studio) | `AI_API_KEY`; `AI_MODEL` defaults to `gemini-flash-lite-latest` (answers in seconds)             |
| `openai_compatible` | Free tier / local            | `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` (Groq: `https://api.groq.com/openai/v1`; Ollama: no key) |

The provider, model and prompt version are stored with every question set.
Temporary "busy" answers (429, 5xx) are retried twice with a short wait.

## Audit execution

1. **Plan.** An administrator creates an audit from an approved question set,
   with an audit period and an auditor. The audit scope is every project whose
   exam date falls inside the period.
2. **Start and check.** The assigned auditor starts the audit and runs the
   automatic checks. Each check is a fixed query in
   `services/audit/checkRunner.js`; the stored result lists the evaluated
   records and the violations by id only. A period without projects gives
   _not applicable_.
3. **Answer.** Manual questions are answered as compliant, nonconforming or
   not applicable with a note. Automatic results cannot be overridden.
4. **Complete.** When every question has an answer the audit is completed and
   its compliance rate stored: compliant / (compliant + nonconforming).

Answers can only change while the audit is In Progress; the database enforces
this as well. Every step is written to the audit log.

## Findings and CAPA (DÖF)

- When an audit is **completed**, every nonconforming answer becomes a
  **finding** linked to its question and clause, and a **CAPA task** is opened
  for it. The root cause and action are suggested by the AI provider from the
  clause, the question and the finding text only; if the provider is not
  available a neutral template is used, so no task is lost.
- The auditor sets the severity and edits the suggestion, and assigns an
  administrator as owner with a due date.
- States: `Open → In Progress → Completed → Verified`, or `Completed → Reopened
→ In Progress`. The owner moves the task up to Completed and records progress
  notes; only the auditor verifies or reopens it.
- Tasks past their due date are flagged `overdue`, tasks due within three days
  `due_soon`; the app shows them to their owners.
- The audit is **closed** only when every CAPA task is Verified.

## Evidence and audit report

- Evidence files go through the same checks as regulation uploads (PDF or
  UTF-8 text, size limit, content check) and are stored under random names.
  Answer evidence is added while the audit is In Progress; CAPA evidence until
  the task is verified. Downloads follow the visibility rules of the audit.
- The audit report (PDF) is available once the audit is completed. It lists
  every question with its clause, type and result, the findings with their
  CAPA tasks, the compliance rate and the integrity of the audit log.

## Release (CD)

`.github/workflows/release.yml` builds the deliverables when a version tag is
pushed (`git tag v1.0.0 && git push origin v1.0.0`) or when started manually
from the Actions tab: a backend package (source, production dependencies,
migrations and seeds) and the Android APK. For a tag, both are attached to a
GitHub Release. No secrets are included; see `docs/KURULUM.md`.

## Result publication

Results are calculated after all jury members have submitted, then published
by an administrator. Students see their final score only after publication.
Published results are final: recalculation is refused and the database
rejects any change to `final_results` of a published project.

## Scoring

A jury member's total for a student is the weighted sum of their criterion
scores (weights sum to 1.0, so totals are on the 0–100 scale). The final score
is the mean of the totals of all jury members who submitted a complete set,
rounded to two decimals. Drafts and incomplete sets are not counted. Results
can be calculated only after every assigned jury member has submitted.

## Code quality and tests

```powershell
npm run lint            # ESLint
npm run format:check    # Prettier (npm run format fixes formatting)
npm run test:unit       # unit tests, no database needed
npm test                # unit + integration tests (needs the database)
```

Integration tests run against the database configured in `.env`. They create
their own uniquely named users and project and remove them afterwards, so
they can be run repeatedly. CATS is always mocked during tests.

The same checks run automatically on GitHub Actions for every push and pull
request to `main` (`.github/workflows/ci.yml`), against a fresh PostgreSQL
database migrated with `database/scripts/migrate.ps1`.
