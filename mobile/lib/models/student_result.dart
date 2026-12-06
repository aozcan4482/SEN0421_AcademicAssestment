/// One project of the signed-in student (GET /api/student/results).
library;

class StudentProjectResult {
  const StudentProjectResult({
    required this.projectId,
    required this.projectName,
    required this.status,
    required this.published,
    this.finalScore,
    this.examDateTime,
    this.publishedAt,
  });

  final int projectId;
  final String projectName;
  final String status;

  /// The score is sent by the server only after publication.
  final bool published;
  final double? finalScore;
  final DateTime? examDateTime;
  final DateTime? publishedAt;

  factory StudentProjectResult.fromJson(Map<String, dynamic> json) {
    DateTime? date(Object? v) =>
        v is String ? DateTime.tryParse(v)?.toLocal() : null;
    final score = json['final_score'];
    return StudentProjectResult(
      projectId: json['project_id'] as int,
      projectName: json['project_name'] as String,
      status: json['status'] as String,
      published: json['results_published'] as bool? ?? false,
      finalScore: score is num ? score.toDouble() : null,
      examDateTime: date(json['exam_datetime']),
      publishedAt: date(json['results_published_at']),
    );
  }
}
