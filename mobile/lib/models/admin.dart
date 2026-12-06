/// Data models for the administrator screens. They mirror the JSON returned
/// by the /api/admin endpoints.
library;

DateTime? _parseDate(Object? value) =>
    value is String ? DateTime.tryParse(value)?.toLocal() : null;

double? _toDouble(Object? value) => value is num ? value.toDouble() : null;

/// The roles an administrator can assign.
const assignableRoles = ['Admin', 'Jury', 'Student', 'Auditor'];

/// A registered user account (GET /api/admin/users).
class ManagedUser {
  const ManagedUser({
    required this.id,
    required this.username,
    required this.name,
    required this.role,
    required this.isActive,
    this.email,
  });

  final int id;
  final String username;
  final String name;
  final String role;
  final bool isActive;
  final String? email;

  factory ManagedUser.fromJson(Map<String, dynamic> json) {
    return ManagedUser(
      id: json['user_id'] as int,
      username: json['cats_username'] as String,
      name: json['name'] as String,
      role: json['role'] as String,
      isActive: json['is_active'] as bool? ?? true,
      email: json['email'] as String?,
    );
  }
}

/// One entry of GET /api/admin/projects.
class AdminProjectSummary {
  const AdminProjectSummary({
    required this.id,
    required this.name,
    required this.status,
    required this.resultsPublished,
    required this.memberCount,
    required this.juryCount,
    required this.completedJuryCount,
    required this.pendingUnlockCount,
    this.advisorName,
    this.examDateTime,
  });

  final int id;
  final String name;
  final String status;
  final bool resultsPublished;
  final int memberCount;
  final int juryCount;
  final int completedJuryCount;
  final int pendingUnlockCount;
  final String? advisorName;
  final DateTime? examDateTime;

  double get progress => juryCount == 0 ? 0 : completedJuryCount / juryCount;

  factory AdminProjectSummary.fromJson(Map<String, dynamic> json) {
    return AdminProjectSummary(
      id: json['project_id'] as int,
      name: json['project_name'] as String,
      status: json['status'] as String,
      resultsPublished: json['results_published'] as bool? ?? false,
      memberCount: json['member_count'] as int? ?? 0,
      juryCount: json['jury_count'] as int? ?? 0,
      completedJuryCount: json['completed_jury_count'] as int? ?? 0,
      pendingUnlockCount: json['pending_unlock_count'] as int? ?? 0,
      advisorName: json['advisor_name'] as String?,
      examDateTime: _parseDate(json['exam_datetime']),
    );
  }
}

/// A person attached to a project: a team member or a jury member.
class ProjectPerson {
  const ProjectPerson({
    required this.id,
    required this.name,
    required this.username,
    this.isCompleted = false,
  });

  final int id;
  final String name;
  final String username;

  /// For jury members: all scores of the project submitted.
  final bool isCompleted;

  factory ProjectPerson.member(Map<String, dynamic> json) => ProjectPerson(
        id: json['student_id'] as int,
        name: json['name'] as String,
        username: json['username'] as String,
      );

  factory ProjectPerson.jury(Map<String, dynamic> json) => ProjectPerson(
        id: json['jury_id'] as int,
        name: json['name'] as String,
        username: json['username'] as String,
        isCompleted: json['is_completed'] as bool? ?? false,
      );
}

/// GET /api/admin/projects/:id
class AdminProjectDetail {
  const AdminProjectDetail({
    required this.id,
    required this.name,
    required this.status,
    required this.resultsPublished,
    required this.members,
    required this.juries,
    this.description,
    this.advisorId,
    this.advisorName,
    this.examDateTime,
  });

  final int id;
  final String name;
  final String status;
  final bool resultsPublished;
  final List<ProjectPerson> members;
  final List<ProjectPerson> juries;
  final String? description;
  final int? advisorId;
  final String? advisorName;
  final DateTime? examDateTime;

  bool get allJuriesCompleted =>
      juries.isNotEmpty && juries.every((j) => j.isCompleted);

  factory AdminProjectDetail.fromJson(Map<String, dynamic> json) {
    return AdminProjectDetail(
      id: json['project_id'] as int,
      name: json['project_name'] as String,
      status: json['status'] as String,
      resultsPublished: json['results_published'] as bool? ?? false,
      description: json['description'] as String?,
      advisorId: json['advisor_id'] as int?,
      advisorName: json['advisor_name'] as String?,
      examDateTime: _parseDate(json['exam_datetime']),
      members: (json['members'] as List<dynamic>? ?? const [])
          .map((m) => ProjectPerson.member(m as Map<String, dynamic>))
          .toList(),
      juries: (json['juries'] as List<dynamic>? ?? const [])
          .map((j) => ProjectPerson.jury(j as Map<String, dynamic>))
          .toList(),
    );
  }
}

/// A student's stored final score.
class StudentFinalScore {
  const StudentFinalScore(
      {required this.studentId, required this.name, this.finalScore});

  final int studentId;
  final String name;
  final double? finalScore;

  factory StudentFinalScore.fromJson(Map<String, dynamic> json) {
    return StudentFinalScore(
      studentId: json['student_id'] as int,
      name: json['name'] as String,
      finalScore: _toDouble(json['final_score']),
    );
  }
}

/// GET /api/admin/projects/:id/results
class ProjectResults {
  const ProjectResults({required this.published, required this.results});

  final bool published;
  final List<StudentFinalScore> results;

  /// Results can be published once every member has a final score.
  bool get complete =>
      results.isNotEmpty && results.every((r) => r.finalScore != null);

  factory ProjectResults.fromJson(Map<String, dynamic> json) {
    return ProjectResults(
      published: json['results_published'] as bool? ?? false,
      results: (json['results'] as List<dynamic>? ?? const [])
          .map((r) => StudentFinalScore.fromJson(r as Map<String, dynamic>))
          .toList(),
    );
  }
}

/// An unlock request as the administrator sees it.
class UnlockRequest {
  const UnlockRequest({
    required this.id,
    required this.status,
    required this.reason,
    required this.projectName,
    required this.juryName,
    required this.studentName,
    this.requestedAt,
    this.resolutionNote,
  });

  final int id;
  final String status;
  final String reason;
  final String projectName;
  final String juryName;
  final String studentName;
  final DateTime? requestedAt;
  final String? resolutionNote;

  bool get isPending => status == 'Pending';

  factory UnlockRequest.fromJson(Map<String, dynamic> json) {
    return UnlockRequest(
      id: json['request_id'] as int,
      status: json['status'] as String,
      reason: json['reason'] as String,
      projectName: json['project_name'] as String? ?? '',
      juryName: json['jury_name'] as String? ?? '',
      studentName: json['student_name'] as String? ?? '',
      requestedAt: _parseDate(json['requested_at']),
      resolutionNote: json['resolution_note'] as String?,
    );
  }
}
