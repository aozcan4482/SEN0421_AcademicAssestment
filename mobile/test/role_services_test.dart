import 'dart:convert';

import 'package:academic_assessment/services/admin_service.dart';
import 'package:academic_assessment/services/api_client.dart';
import 'package:academic_assessment/services/jury_service.dart';
import 'package:academic_assessment/services/student_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// Records every request and answers with [reply].
class _Recorder {
  final requests = <http.Request>[];

  ApiClient client(Object? Function(http.Request) reply) => ApiClient(
        baseUrl: 'http://server:3000',
        httpClient: MockClient((req) async {
          requests.add(req);
          return http.Response(jsonEncode(reply(req)), 200);
        }),
      )..token = 't';

  http.Request get last => requests.last;
  Map<String, dynamic> get lastBody =>
      jsonDecode(last.body) as Map<String, dynamic>;
}

const _project = {
  'project_id': 1,
  'project_name': 'P',
  'status': 'Pending',
  'results_published': false,
  'members': [],
  'juries': [],
};

void main() {
  test('jury unlock request sends the trimmed reason', () async {
    final r = _Recorder();
    await JuryService(r.client((_) => {'request_id': 1})).requestUnlock(
        projectId: 1, studentId: 4, reason: '  Wrong score entered  ');
    expect(r.last.method, 'POST');
    expect(r.last.url.path, '/api/jury/projects/1/students/4/unlock-requests');
    expect(r.lastBody, {'reason': 'Wrong score entered'});
  });

  test('student results', () async {
    final r = _Recorder();
    final results = await StudentService(r.client((_) => [
          {
            'project_id': 1,
            'project_name': 'P',
            'status': 'Completed',
            'results_published': true,
            'final_score': 90.5,
          }
        ])).listResults();
    expect(r.last.url.path, '/api/student/results');
    expect(results.single.finalScore, 90.5);
  });

  group('AdminService', () {
    test('creates a project with only the fields that are set', () async {
      final r = _Recorder();
      await AdminService(r.client((_) => _project)).createProject(
          name: ' P ',
          description: '',
          advisorId: 2,
          examDateTime: DateTime(2026, 12, 15, 10, 0));
      expect(r.last.url.path, '/api/admin/projects');
      expect(r.lastBody, {
        'project_name': 'P',
        'advisor_id': 2,
        'exam_datetime': '2026-12-15T10:00',
      });
    });

    test('sets members and juries with PUT', () async {
      final r = _Recorder();
      final admin = AdminService(r.client((_) => _project));
      await admin.setMembers(1, [4, 5]);
      expect(r.last.method, 'PUT');
      expect(r.last.url.path, '/api/admin/projects/1/members');
      expect(r.lastBody, {
        'student_ids': [4, 5]
      });
      await admin.setJuries(1, [2]);
      expect(r.last.url.path, '/api/admin/projects/1/juries');
    });

    test('calculating results reloads the stored results', () async {
      final r = _Recorder();
      final results = await AdminService(r.client((req) => req.method == 'POST'
          ? {'project_id': 1, 'results': []}
          : {
              'results_published': false,
              'results': [
                {'student_id': 4, 'name': 'S1', 'final_score': 80}
              ]
            })).calculateResults(1);
      expect(r.requests.map((q) => '${q.method} ${q.url.path}'), [
        'POST /api/admin/projects/1/results',
        'GET /api/admin/projects/1/results',
      ]);
      expect(results.complete, isTrue);
    });

    test('approve without a note sends an empty body; reject sends the note',
        () async {
      final r = _Recorder();
      final admin = AdminService(r.client((_) => {'request_id': 3}));
      await admin.approveUnlock(3, note: '  ');
      expect(r.last.url.path, '/api/admin/unlock-requests/3/approve');
      expect(r.lastBody, isEmpty);
      await admin.rejectUnlock(3, ' Scores are correct ');
      expect(r.last.url.path, '/api/admin/unlock-requests/3/reject');
      expect(r.lastBody, {'note': 'Scores are correct'});
    });

    test('filters unlock requests and users with query parameters', () async {
      final r = _Recorder();
      final admin = AdminService(r.client((_) => []));
      await admin.listUnlockRequests(status: 'Pending');
      expect(r.last.url.toString(),
          'http://server:3000/api/admin/unlock-requests?status=Pending');
      await admin.listUsers(role: 'Jury', search: 'demo');
      expect(r.last.url.queryParameters, {'role': 'Jury', 'q': 'demo'});
    });

    test('registers users without a password and deactivates with PATCH',
        () async {
      final r = _Recorder();
      final user = {
        'user_id': 9,
        'cats_username': 'auditor.demo',
        'name': 'Demo Auditor',
        'role': 'Auditor',
        'is_active': true,
      };
      final admin = AdminService(r.client((_) => user));
      await admin.createUser(
          username: 'auditor.demo', name: 'Demo Auditor', role: 'Auditor');
      expect(r.lastBody, {
        'cats_username': 'auditor.demo',
        'name': 'Demo Auditor',
        'role': 'Auditor',
      });
      expect(r.lastBody.containsKey('password'), isFalse);
      await admin.setActive(9, false);
      expect(r.last.method, 'PATCH');
      expect(r.last.url.path, '/api/admin/users/9');
      expect(r.lastBody, {'is_active': false});
    });
  });
}
