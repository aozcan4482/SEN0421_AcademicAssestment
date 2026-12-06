import '../models/admin.dart';
import 'api_client.dart';

/// Administrator operations: projects, assignments, results, unlock
/// requests and user accounts. Every rule is enforced by the server; the app
/// only shows the server's message when an action is refused.
class AdminService {
  AdminService(this._api);

  final ApiClient _api;

  // --- Projects --------------------------------------------------------------

  Future<List<AdminProjectSummary>> listProjects() async {
    final json = await _api.get('/admin/projects') as List<dynamic>;
    return json
        .map((p) => AdminProjectSummary.fromJson(p as Map<String, dynamic>))
        .toList();
  }

  Future<AdminProjectDetail> getProject(int projectId) async {
    final json =
        await _api.get('/admin/projects/$projectId') as Map<String, dynamic>;
    return AdminProjectDetail.fromJson(json);
  }

  Future<AdminProjectDetail> createProject({
    required String name,
    String? description,
    int? advisorId,
    DateTime? examDateTime,
  }) async {
    final json = await _api.post('/admin/projects', {
      'project_name': name.trim(),
      if (description != null && description.trim().isNotEmpty)
        'description': description.trim(),
      if (advisorId != null) 'advisor_id': advisorId,
      if (examDateTime != null)
        'exam_datetime': formatApiDateTime(examDateTime),
    }) as Map<String, dynamic>;
    return AdminProjectDetail.fromJson(json);
  }

  Future<AdminProjectDetail> setMembers(int projectId, List<int> studentIds) =>
      _putProject(
          '/admin/projects/$projectId/members', {'student_ids': studentIds});

  Future<AdminProjectDetail> setJuries(int projectId, List<int> juryIds) =>
      _putProject('/admin/projects/$projectId/juries', {'jury_ids': juryIds});

  Future<AdminProjectDetail> _putProject(String path, Object body) async {
    final json = await _api.put(path, body) as Map<String, dynamic>;
    return AdminProjectDetail.fromJson(json);
  }

  // --- Results ---------------------------------------------------------------

  Future<ProjectResults> getResults(int projectId) async {
    final json = await _api.get('/admin/projects/$projectId/results')
        as Map<String, dynamic>;
    return ProjectResults.fromJson(json);
  }

  /// Calculates the weighted final scores (all jury members must have
  /// submitted) and returns the stored results.
  Future<ProjectResults> calculateResults(int projectId) async {
    await _api.post('/admin/projects/$projectId/results');
    return getResults(projectId);
  }

  /// Publishes the results to the students. Published results are final.
  Future<ProjectResults> publishResults(int projectId) async {
    final json = await _api.post('/admin/projects/$projectId/results/publish')
        as Map<String, dynamic>;
    return ProjectResults.fromJson(json);
  }

  // --- Unlock requests -------------------------------------------------------

  Future<List<UnlockRequest>> listUnlockRequests({String? status}) async {
    final query = status == null ? '' : '?status=$status';
    final json =
        await _api.get('/admin/unlock-requests$query') as List<dynamic>;
    return json
        .map((r) => UnlockRequest.fromJson(r as Map<String, dynamic>))
        .toList();
  }

  Future<void> approveUnlock(int requestId, {String? note}) async {
    await _api.post('/admin/unlock-requests/$requestId/approve', {
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
  }

  /// A note is required when rejecting, so the jury member knows why.
  Future<void> rejectUnlock(int requestId, String note) async {
    await _api.post(
        '/admin/unlock-requests/$requestId/reject', {'note': note.trim()});
  }

  // --- Users -----------------------------------------------------------------

  Future<List<ManagedUser>> listUsers({String? role, String? search}) async {
    final params = <String, String>{
      if (role != null) 'role': role,
      if (search != null && search.trim().isNotEmpty) 'q': search.trim(),
    };
    final query =
        params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    final json = await _api.get('/admin/users$query') as List<dynamic>;
    return json
        .map((u) => ManagedUser.fromJson(u as Map<String, dynamic>))
        .toList();
  }

  /// Registers a CATS account. No password is entered: jury members,
  /// students and auditors sign in with their CATS credentials.
  Future<ManagedUser> createUser({
    required String username,
    required String name,
    required String role,
    String? email,
  }) async {
    final json = await _api.post('/admin/users', {
      'cats_username': username.trim(),
      'name': name.trim(),
      'role': role,
      if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
    }) as Map<String, dynamic>;
    return ManagedUser.fromJson(json);
  }

  /// Accounts are deactivated instead of deleted, so history stays intact.
  Future<ManagedUser> setActive(int userId, bool active) async {
    final json = await _api.patch('/admin/users/$userId', {'is_active': active})
        as Map<String, dynamic>;
    return ManagedUser.fromJson(json);
  }
}

/// "2026-12-15T10:00" in local time, the format the API accepts.
String formatApiDateTime(DateTime dt) {
  String two(int v) => v.toString().padLeft(2, '0');
  return '${dt.year}-${two(dt.month)}-${two(dt.day)}T${two(dt.hour)}:${two(dt.minute)}';
}
