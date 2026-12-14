import 'dart:convert';
import 'dart:typed_data';

import 'package:academic_assessment/services/api_client.dart';
import 'package:academic_assessment/services/audit_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _audit = {
  'audit': {
    'audit_id': 9,
    'title': 'T',
    'status': 'In Progress',
    'auditor_id': 4,
    'period_start': '2026-12-01',
    'period_end': '2026-12-31',
  },
  'summary': {},
  'questions': [],
  'findings': [],
};

void main() {
  late List<http.Request> requests;
  late Object? Function(http.Request) reply;

  AuditService service() {
    requests = [];
    final api = ApiClient(
      baseUrl: 'http://server:3000',
      httpClient: MockClient((req) async {
        requests.add(req);
        final body = reply(req);
        return body is Uint8List
            ? http.Response.bytes(body, 200,
                headers: {'content-type': 'application/pdf'})
            : http.Response(jsonEncode(body), 200,
                headers: {'content-type': 'application/json; charset=utf-8'});
      }),
    )..token = 't';
    return AuditService(api);
  }

  test('uploads a regulation as multipart with the right content type',
      () async {
    reply = (_) => {
          'regulation_id': 1,
          'title': 'Yönerge',
          'version': '1.0',
          'clause_count': 7,
        };
    final created = await service().uploadRegulation(
        title: ' Yönerge ',
        version: '1.0',
        fileName: 'yonerge.pdf',
        bytes: Uint8List.fromList(utf8.encode('%PDF-1.4 test')));
    expect(created.clauseCount, 7);
    final req = requests.single;
    expect(req.url.path, '/api/audit/regulations');
    expect(req.headers['Authorization'], 'Bearer t');
    expect(req.headers['content-type'], startsWith('multipart/form-data'));
    final body = latin1.decode(req.bodyBytes);
    expect(body, contains('name="title"'));
    expect(body, contains('filename="yonerge.pdf"'));
    expect(body, contains('content-type: application/pdf'));
  });

  test('plans an audit and conducts it', () async {
    reply = (_) => _audit;
    final s = service();
    await s.createAudit(
        title: 'T',
        questionSetId: 5,
        auditorId: 4,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31');
    expect(jsonDecode(requests.last.body), {
      'title': 'T',
      'question_set_id': 5,
      'auditor_id': 4,
      'period_start': '2026-12-01',
      'period_end': '2026-12-31',
    });
    await s.runChecks(9);
    expect(requests.last.url.path, '/api/audits/9/run-checks');
    await s.answer(9, 2, result: 'nonconforming', note: '  Karar yok. ');
    expect(requests.last.method, 'PUT');
    expect(jsonDecode(requests.last.body),
        {'result': 'nonconforming', 'note': 'Karar yok.'});
  });

  test('downloads the audit report as bytes', () async {
    reply = (_) => Uint8List.fromList([37, 80, 68, 70]);
    final bytes = await service().auditReport(9);
    expect(requests.single.url.path, '/api/audits/9/report.pdf');
    expect(bytes, [37, 80, 68, 70]);
  });

  test('CAPA: filters, progress and review', () async {
    reply = (req) => req.url.path == '/api/capa'
        ? []
        : {
            'capa_id': 8,
            'root_cause': 'r',
            'action': 'a',
            'state': 'Completed'
          };
    final s = service();
    await s.listCapa(mine: true, overdue: true);
    expect(requests.last.url.toString(),
        'http://server:3000/api/capa?mine=true&overdue=true');
    await s.addProgress(8, ' Bitti ', state: 'Completed');
    expect(jsonDecode(requests.last.body),
        {'note': 'Bitti', 'state': 'Completed'});
    await s.review(8, verify: false, note: 'Eksik kanıt');
    expect(requests.last.url.path, '/api/capa/8/reopen');
    await s.updateCapa(8, ownerId: 1, dueDate: '2026-12-31');
    expect(jsonDecode(requests.last.body),
        {'owner_id': 1, 'due_date': '2026-12-31'});
  });

  test('a text file is sent as text/plain', () {
    expect(ApiClient.contentTypeFor('notes.TXT').mimeType, 'text/plain');
    expect(ApiClient.contentTypeFor('a.pdf').mimeType, 'application/pdf');
  });
}
