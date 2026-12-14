import 'dart:typed_data';

import '../models/audit.dart';
import 'api_client.dart';

/// Audit module operations for auditors and administrators: regulations,
/// question sets, audits, findings and CAPA (DÖF) tasks. The server enforces
/// every rule; the app shows its message when an action is refused.
class AuditService {
  AuditService(this._api);

  final ApiClient _api;

  List<T> _list<T>(Object? json, T Function(Map<String, dynamic>) f) =>
      (json as List<dynamic>).map((e) => f(e as Map<String, dynamic>)).toList();

  // --- Regulations -------------------------------------------------------------

  Future<List<RegulationSummary>> listRegulations() async =>
      _list(await _api.get('/audit/regulations'), RegulationSummary.fromJson);

  Future<RegulationDetail> getRegulation(int id) async =>
      RegulationDetail.fromJson(
          await _api.get('/audit/regulations/$id') as Map<String, dynamic>);

  Future<RegulationSummary> uploadRegulation({
    required String title,
    required String version,
    required String fileName,
    required Uint8List bytes,
    String? effectiveDate,
  }) async {
    final json = await _api.upload('/audit/regulations',
        fileName: fileName,
        bytes: bytes,
        fields: {
          'title': title.trim(),
          'version': version.trim(),
          if (effectiveDate != null) 'effective_date': effectiveDate,
        }) as Map<String, dynamic>;
    return RegulationSummary.fromJson(json);
  }

  Future<List<CheckType>> checkTypes() async =>
      _list(await _api.get('/audit/check-types'), CheckType.fromJson);

  // --- Question sets -----------------------------------------------------------

  Future<QuestionSetDetail> generateQuestionSet(int regulationId) async =>
      QuestionSetDetail.fromJson(
          await _api.post('/audit/regulations/$regulationId/question-sets')
              as Map<String, dynamic>);

  Future<List<QuestionSetSummary>> listQuestionSets({String? status}) async =>
      _list(
          await _api.get(
              '/audit/question-sets${status == null ? '' : '?status=$status'}'),
          QuestionSetSummary.fromJson);

  Future<QuestionSetDetail> getQuestionSet(int setId) async =>
      QuestionSetDetail.fromJson(await _api.get('/audit/question-sets/$setId')
          as Map<String, dynamic>);

  /// [changes] may hold text, section, clause_id, mode, check_type, parameters.
  Future<void> updateQuestion(
          int setId, int questionId, Map<String, Object?> changes) =>
      _api.patch('/audit/question-sets/$setId/questions/$questionId', changes);

  Future<void> addQuestion(int setId, Map<String, Object?> question) =>
      _api.post('/audit/question-sets/$setId/questions', question);

  Future<void> deleteQuestion(int setId, int questionId) =>
      _api.delete('/audit/question-sets/$setId/questions/$questionId');

  Future<void> approveQuestionSet(int setId) =>
      _api.post('/audit/question-sets/$setId/approve');

  // --- Audits ------------------------------------------------------------------

  Future<List<AuditSummary>> listAudits() async =>
      _list(await _api.get('/audits'), AuditSummary.fromJson);

  Future<AuditDetail> getAudit(int id) async => AuditDetail.fromJson(
      await _api.get('/audits/$id') as Map<String, dynamic>);

  Future<AuditDetail> createAudit({
    required String title,
    required int questionSetId,
    required int auditorId,
    required String periodStart,
    required String periodEnd,
    String? plannedDate,
  }) async =>
      AuditDetail.fromJson(await _api.post('/audits', {
        'title': title.trim(),
        'question_set_id': questionSetId,
        'auditor_id': auditorId,
        'period_start': periodStart,
        'period_end': periodEnd,
        if (plannedDate != null) 'planned_date': plannedDate,
      }) as Map<String, dynamic>);

  Future<AuditDetail> _auditAction(int id, String action) async =>
      AuditDetail.fromJson(
          await _api.post('/audits/$id/$action') as Map<String, dynamic>);

  Future<AuditDetail> startAudit(int id) => _auditAction(id, 'start');
  Future<AuditDetail> runChecks(int id) => _auditAction(id, 'run-checks');
  Future<AuditDetail> completeAudit(int id) => _auditAction(id, 'complete');
  Future<void> closeAudit(int id) => _api.post('/audits/$id/close');

  Future<AuditDetail> answer(int auditId, int questionId,
          {required String result, String? note}) async =>
      AuditDetail.fromJson(
          await _api.put('/audits/$auditId/answers/$questionId', {
        'result': result,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      }) as Map<String, dynamic>);

  Future<void> addAnswerEvidence(int auditId, int questionId,
          {required String fileName, required Uint8List bytes}) =>
      _api.upload('/audits/$auditId/answers/$questionId/evidence',
          fileName: fileName, bytes: bytes);

  Future<void> updateFinding(int findingId,
          {String? severity, String? description}) =>
      _api.patch('/audits/findings/$findingId', {
        if (severity != null) 'severity': severity,
        if (description != null) 'description': description.trim(),
      });

  Future<Uint8List> auditReport(int auditId) =>
      _api.getBytes('/audits/$auditId/report.pdf');

  Future<Uint8List> downloadEvidence(int evidenceId) =>
      _api.getBytes('/audits/evidence/$evidenceId');

  // --- CAPA (DÖF) tasks --------------------------------------------------------

  Future<List<CapaTask>> listCapa({bool mine = false, bool overdue = false}) {
    final params = [if (mine) 'mine=true', if (overdue) 'overdue=true'];
    return _api
        .get('/capa${params.isEmpty ? '' : '?${params.join('&')}'}')
        .then((json) => _list(json, CapaTask.fromJson));
  }

  Future<CapaTask> getCapa(int id) async =>
      CapaTask.fromJson(await _api.get('/capa/$id') as Map<String, dynamic>);

  Future<CapaTask> updateCapa(int id,
          {String? rootCause,
          String? action,
          int? ownerId,
          String? dueDate}) async =>
      CapaTask.fromJson(await _api.patch('/capa/$id', {
        if (rootCause != null) 'root_cause': rootCause.trim(),
        if (action != null) 'action': action.trim(),
        if (ownerId != null) 'owner_id': ownerId,
        if (dueDate != null) 'due_date': dueDate,
      }) as Map<String, dynamic>);

  /// Owner: progress note, optionally moving to In Progress or Completed.
  Future<CapaTask> addProgress(int id, String note, {String? state}) async =>
      CapaTask.fromJson(await _api.post('/capa/$id/progress', {
        'note': note.trim(),
        if (state != null) 'state': state,
      }) as Map<String, dynamic>);

  /// Auditor: verify or reopen a completed task.
  Future<CapaTask> review(int id,
          {required bool verify, required String note}) async =>
      CapaTask.fromJson(await _api.post(
          '/capa/$id/${verify ? 'verify' : 'reopen'}',
          {'note': note.trim()}) as Map<String, dynamic>);

  Future<void> addCapaEvidence(int id,
          {required String fileName, required Uint8List bytes}) =>
      _api.upload('/capa/$id/evidence', fileName: fileName, bytes: bytes);
}
