import 'package:academic_assessment/models/admin.dart';
import 'package:academic_assessment/models/project.dart';
import 'package:academic_assessment/models/student_result.dart';
import 'package:academic_assessment/models/user.dart';
import 'package:academic_assessment/screens/admin/admin_home_screen.dart';
import 'package:academic_assessment/screens/audit/auditor_home_screen.dart';
import 'package:academic_assessment/screens/home_screen.dart';
import 'package:academic_assessment/screens/role_routes.dart';
import 'package:academic_assessment/screens/student_results_screen.dart';
import 'package:flutter_test/flutter_test.dart';

AppUser _user(String role) =>
    AppUser(id: 1, username: 'u', name: 'User', role: role);

void main() {
  group('homeRouteFor', () {
    test('sends each role to its own home screen', () {
      expect(homeRouteFor(_user('Admin')), AdminHomeScreen.route);
      expect(homeRouteFor(_user('Jury')), HomeScreen.route);
      expect(homeRouteFor(_user('Student')), StudentResultsScreen.route);
    });

    test('auditors open the audit module; unknown roles are not let in', () {
      expect(homeRouteFor(_user('Auditor')), AuditorHomeScreen.route);
      expect(homeRouteFor(_user('Guest')), isNull);
    });
  });

  group('jury unlock requests', () {
    Map<String, dynamic> student(
            {required bool submitted, Map<String, dynamic>? unlock}) =>
        {
          'student_id': 4,
          'name': 'Demo Student One',
          'username': 'student.d1',
          'evaluated': true,
          'submitted': submitted,
          'scores': const [],
          'unlock_request': unlock,
        };

    test('parses the latest request', () {
      final s = StudentEvaluation.fromJson(student(submitted: true, unlock: {
        'request_id': 7,
        'status': 'Pending',
        'requested_at': '2026-12-05T09:00:00.000Z',
        'resolution_note': null,
      }));
      expect(s.unlockRequest!.id, 7);
      expect(s.unlockRequest!.isPending, isTrue);
      expect(s.canRequestUnlock, isFalse);
    });

    test('a submitted student without an open request can be unlocked', () {
      expect(
          StudentEvaluation.fromJson(student(submitted: true)).canRequestUnlock,
          isTrue);
      expect(
          StudentEvaluation.fromJson(student(submitted: true, unlock: {
            'request_id': 8,
            'status': 'Rejected',
            'resolution_note': 'Scores are correct',
          })).canRequestUnlock,
          isTrue);
      expect(
          StudentEvaluation.fromJson(student(submitted: false))
              .canRequestUnlock,
          isFalse);
    });

    test('project detail knows when results are published', () {
      final p = ProjectDetail.fromJson(const {
        'project_id': 1,
        'project_name': 'P',
        'status': 'Completed',
        'results_published': true,
      });
      expect(p.resultsPublished, isTrue);
    });
  });

  group('admin models', () {
    test('project summary counts and progress', () {
      final p = AdminProjectSummary.fromJson(const {
        'project_id': 1,
        'project_name': 'Smart Campus Navigation',
        'exam_datetime': '2026-12-15T07:00:00.000Z',
        'status': 'In Progress',
        'results_published': false,
        'advisor_name': 'Demo Jury One',
        'member_count': 2,
        'jury_count': 2,
        'completed_jury_count': 1,
        'pending_unlock_count': 1,
      });
      expect(p.progress, 0.5);
      expect(p.pendingUnlockCount, 1);
      expect(p.examDateTime, isNotNull);
    });

    test('project detail with members and jury completion', () {
      final p = AdminProjectDetail.fromJson(const {
        'project_id': 1,
        'project_name': 'P',
        'status': 'In Progress',
        'results_published': false,
        'advisor_id': 2,
        'members': [
          {'student_id': 4, 'name': 'S1', 'username': 's1'}
        ],
        'juries': [
          {'jury_id': 2, 'name': 'J1', 'username': 'j1', 'is_completed': true},
          {'jury_id': 3, 'name': 'J2', 'username': 'j2', 'is_completed': false},
        ],
      });
      expect(p.members.single.id, 4);
      expect(p.juries.map((j) => j.id), [2, 3]);
      expect(p.allJuriesCompleted, isFalse);
    });

    test('results are complete when every member has a score', () {
      final r = ProjectResults.fromJson(const {
        'results_published': false,
        'results': [
          {'student_id': 4, 'name': 'S1', 'final_score': 84.5},
          {'student_id': 5, 'name': 'S2', 'final_score': null},
        ],
      });
      expect(r.results.first.finalScore, 84.5);
      expect(r.complete, isFalse);
    });

    test('unlock request and managed user', () {
      final r = UnlockRequest.fromJson(const {
        'request_id': 3,
        'status': 'Pending',
        'reason': 'Wrong criterion scored',
        'project_name': 'P',
        'jury_name': 'J1',
        'student_name': 'S1',
        'requested_at': '2026-12-05T09:00:00.000Z',
      });
      expect(r.isPending, isTrue);
      expect(r.studentName, 'S1');

      final u = ManagedUser.fromJson(const {
        'user_id': 9,
        'cats_username': 'auditor.demo',
        'name': 'Demo Auditor',
        'email': null,
        'role': 'Auditor',
        'is_active': false,
      });
      expect(u.username, 'auditor.demo');
      expect(u.isActive, isFalse);
    });
  });

  group('student results', () {
    test('the score is only present after publication', () {
      final hidden = StudentProjectResult.fromJson(const {
        'project_id': 1,
        'project_name': 'P',
        'status': 'Completed',
        'results_published': false,
        'final_score': null,
      });
      expect(hidden.published, isFalse);
      expect(hidden.finalScore, isNull);

      final shown = StudentProjectResult.fromJson(const {
        'project_id': 1,
        'project_name': 'P',
        'status': 'Completed',
        'results_published': true,
        'results_published_at': '2026-12-20T10:00:00.000Z',
        'final_score': 88,
      });
      expect(shown.finalScore, 88.0);
      expect(shown.publishedAt, isNotNull);
    });
  });
}
