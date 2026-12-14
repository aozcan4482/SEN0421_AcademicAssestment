# Mobile Client (Flutter)

Android client of the Academic Assessment & Audit Management System. After
sign-in the app opens the screens of the user's role:

| Role | Screens |
|---|---|
| Jury | Assigned projects, score entry and submission, unlock requests for submitted scores and their status |
| Student | Own projects; the final score appears once the results are published |
| Admin | Projects (create, assign team and jury, calculate and publish results), unlock requests (approve / reject with a note), user accounts (register CATS users, deactivate / reactivate), **Audit** section (plan audits, regulations, CAPA tasks assigned to them) |
| Auditor | **Audit** module: upload regulations (PDF/TXT), generate and review question sets with AI and approve them, conduct audits (start, run automatic checks, answer manual questions with evidence, complete, close), findings and CAPA tasks (verify / reopen), save the audit report as PDF |

The audit module has three tabs - Audits, Regulations, CAPA. CAPA owners
(administrators) record progress notes and evidence and move their tasks to
In Progress and Completed; overdue tasks are highlighted.

## Structure

```
lib/
  main.dart                 App start, routes, session-expiry handling
  config/app_theme.dart     Colours and theme
  models/                   API data models (user, projects, criteria, scores)
  services/
    api_client.dart         JSON/HTTP client, bearer token, error mapping
    session_store.dart      Token in secure storage, server address in preferences
    auth_service.dart       Sign-in, sign-out, session restore
    jury_service.dart       Assigned projects, score entry, unlock requests
    student_service.dart    Student's projects and published results
    admin_service.dart      Projects, assignments, results, unlock requests, users
    audit_service.dart      Regulations, question sets, audits, findings, CAPA
    app_services.dart       Makes the services available to all screens
  screens/
    role_routes.dart        First screen of each role
    home_screen.dart        Jury: assigned projects
    evaluation_screen.dart  Jury: members, grading, unlock requests
    student_results_screen.dart
    admin/                  Admin home (projects, unlock requests, users, audit),
                            project detail, new project
    audit/                  Auditor home and the audit module screens
  widgets/                  Grading form, status badge, user picker, dialogs
  utils/formatters.dart     Date formatting, score and URL validation
test/                       Unit and widget tests
```

## Requirements

- Flutter 3.24 or later (`flutter doctor` without Android toolchain errors)
- Android emulator or an Android phone
- The backend running (see `backend/README.md`)

## Run

```powershell
cd mobile
flutter pub get
flutter run
```

On first launch open **Server settings** on the login screen:

| Device | Server address |
|---|---|
| Android emulator | `http://10.0.2.2:3000` (default) |
| Phone on the same Wi-Fi | `http://<computer IPv4 address>:3000` (`ipconfig`) |

Use **Test connection** to check that the API and database are reachable.

For local development without CATS accounts, start the backend with
`CATS_MODE=mock` and sign in with the configured `CATS_MOCK_PASSWORD` as a
demo jury (`jury.demo1`), student (`student.d1`) or auditor (`auditor.demo`)
account. The `admin`
account uses its local password (`npm run set-admin-password` in `backend`).

## Security

- The session token is stored in Android Keystore-backed secure storage;
  passwords are never stored.
- When the token expires the app signs out and returns to the login screen.
- Plain HTTP is allowed only for the development server; production uses HTTPS.

## Quality checks

```powershell
dart format lib test
flutter analyze
flutter test
```

The same checks run on GitHub Actions for every pull request.
