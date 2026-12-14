/// Data models of the audit module: regulations, question sets, audits,
/// findings and CAPA (DÖF) tasks. They mirror the JSON of /api/audit,
/// /api/audits and /api/capa.
library;

DateTime? _date(Object? v) =>
    v is String ? DateTime.tryParse(v)?.toLocal() : null;
double? _double(Object? v) => v is num ? v.toDouble() : null;
int _int(Object? v) => v is int ? v : 0;

/// A JSON object as `Map<String, dynamic>`, whatever map type the decoder used.
Map<String, dynamic> _map(Object? v) =>
    v is Map ? Map<String, dynamic>.from(v) : const <String, dynamic>{};
String? _day(Object? v) =>
    v is String && v.length >= 10 ? v.substring(0, 10) : null;
List<T> _list<T>(Object? v, T Function(Map<String, dynamic>) f) =>
    (v as List<dynamic>? ?? const [])
        .map((e) => f(e as Map<String, dynamic>))
        .toList();

// --- Regulations and question sets ---------------------------------------------

class RegulationSummary {
  const RegulationSummary({
    required this.id,
    required this.title,
    required this.version,
    required this.clauseCount,
    required this.questionSetCount,
    required this.hasApprovedSet,
    this.effectiveDate,
    this.uploadedAt,
  });

  final int id;
  final String title;
  final String version;
  final int clauseCount;
  final int questionSetCount;
  final bool hasApprovedSet;
  final String? effectiveDate;
  final DateTime? uploadedAt;

  factory RegulationSummary.fromJson(Map<String, dynamic> json) =>
      RegulationSummary(
        id: json['regulation_id'] as int,
        title: json['title'] as String,
        version: json['version'] as String,
        clauseCount: _int(json['clause_count']),
        questionSetCount: _int(json['question_set_count']),
        hasApprovedSet: json['has_approved_set'] as bool? ?? false,
        effectiveDate: _day(json['effective_date']),
        uploadedAt: _date(json['uploaded_at']),
      );
}

class Clause {
  const Clause(
      {required this.id,
      required this.clauseNo,
      required this.text,
      this.heading});

  final int id;
  final String clauseNo;
  final String text;
  final String? heading;

  String get label =>
      heading == null ? 'Clause $clauseNo' : '$clauseNo · $heading';

  factory Clause.fromJson(Map<String, dynamic> json) => Clause(
        id: json['clause_id'] as int,
        clauseNo: json['clause_no'] as String,
        text: json['text'] as String,
        heading: json['heading'] as String?,
      );
}

class QuestionSetSummary {
  const QuestionSetSummary({
    required this.id,
    required this.status,
    required this.questionCount,
    this.regulationId,
    this.regulationTitle,
    this.regulationVersion,
    this.aiProvider,
    this.aiModel,
    this.generatedAt,
  });

  final int id;
  final String status;
  final int questionCount;
  final int? regulationId;
  final String? regulationTitle;
  final String? regulationVersion;
  final String? aiProvider;
  final String? aiModel;
  final DateTime? generatedAt;

  bool get isApproved => status == 'Approved';
  String get label => regulationTitle == null
      ? 'Question set #$id'
      : '$regulationTitle (v$regulationVersion) · set #$id';

  factory QuestionSetSummary.fromJson(Map<String, dynamic> json) =>
      QuestionSetSummary(
        id: json['question_set_id'] as int,
        status: json['status'] as String,
        questionCount: _int(json['question_count']),
        regulationId: json['regulation_id'] as int?,
        regulationTitle: json['regulation_title'] as String?,
        regulationVersion: json['regulation_version'] as String?,
        aiProvider: json['ai_provider'] as String?,
        aiModel: json['ai_model'] as String?,
        generatedAt: _date(json['generated_at']),
      );
}

class RegulationDetail {
  const RegulationDetail(
      {required this.regulation,
      required this.clauses,
      required this.questionSets});

  final RegulationSummary regulation;
  final List<Clause> clauses;
  final List<QuestionSetSummary> questionSets;

  factory RegulationDetail.fromJson(Map<String, dynamic> json) =>
      RegulationDetail(
        regulation: RegulationSummary.fromJson(
            json['regulation'] as Map<String, dynamic>),
        clauses: _list(json['clauses'], Clause.fromJson),
        questionSets: _list(json['question_sets'], QuestionSetSummary.fromJson),
      );
}

/// A question of a question set, optionally with its answer in an audit.
class AuditQuestion {
  const AuditQuestion({
    required this.id,
    required this.clauseId,
    required this.clauseNo,
    required this.section,
    required this.text,
    required this.mode,
    this.checkType,
    this.parameters = const {},
    this.source,
    this.result,
    this.answerSource,
    this.note,
    this.details = const {},
    this.evidence = const [],
  });

  final int id;
  final int clauseId;
  final String clauseNo;
  final String section;
  final String text;

  /// `auto` (answered by a predefined check) or `manual`.
  final String mode;
  final String? checkType;
  final Map<String, dynamic> parameters;

  /// Who wrote the question: `ai` or `auditor`.
  final String? source;

  /// In an audit: compliant, nonconforming, not_applicable or null.
  final String? result;
  final String? answerSource;
  final String? note;
  final Map<String, dynamic> details;
  final List<EvidenceFile> evidence;

  bool get isAuto => mode == 'auto';
  int get violationCount =>
      (details['violations'] as List<dynamic>?)?.length ?? 0;

  factory AuditQuestion.fromJson(Map<String, dynamic> json) => AuditQuestion(
        id: json['question_id'] as int,
        clauseId: json['clause_id'] as int,
        clauseNo: json['clause_no'] as String? ?? '',
        section: json['section'] as String? ?? '',
        text: json['text'] as String,
        mode: json['mode'] as String,
        checkType: json['check_type'] as String?,
        parameters: _map(json['parameters']),
        source: json['source'] as String?,
        result: json['result'] as String?,
        answerSource: json['source'] is String && json['answer_id'] != null
            ? json['source'] as String
            : null,
        note: json['note'] as String?,
        details: _map(json['details']),
        evidence: _list(json['evidence'], EvidenceFile.fromJson),
      );
}

class QuestionSetDetail {
  const QuestionSetDetail({required this.info, required this.questions});

  final QuestionSetSummary info;
  final List<AuditQuestion> questions;

  factory QuestionSetDetail.fromJson(Map<String, dynamic> json) {
    final info = json['question_set'] as Map<String, dynamic>;
    return QuestionSetDetail(
      info: QuestionSetSummary.fromJson(info),
      questions: _list(json['questions'], AuditQuestion.fromJson),
    );
  }
}

/// An automatic check the AI (and the auditor) can choose.
class CheckType {
  const CheckType(
      {required this.name,
      required this.description,
      required this.parameters});

  final String name;
  final String description;

  /// Parameter name → {min, max}.
  final Map<String, ({int min, int max})> parameters;

  factory CheckType.fromJson(Map<String, dynamic> json) {
    final params = _map(json['parameters']);
    return CheckType(
      name: json['check_type'] as String,
      description: json['description'] as String? ?? '',
      parameters: {
        for (final e in params.entries)
          e.key: (
            min: _map(e.value)['min'] as int? ?? 0,
            max: _map(e.value)['max'] as int? ?? 100,
          ),
      },
    );
  }
}

// --- Audits --------------------------------------------------------------------

class EvidenceFile {
  const EvidenceFile(
      {required this.id,
      required this.name,
      required this.size,
      this.uploadedAt});

  final int id;
  final String name;
  final int size;
  final DateTime? uploadedAt;

  factory EvidenceFile.fromJson(Map<String, dynamic> json) => EvidenceFile(
        id: json['evidence_id'] as int,
        name: json['original_name'] as String,
        size: _int(json['size_bytes']),
        uploadedAt: _date(json['uploaded_at']),
      );
}

class AuditSummary {
  const AuditSummary({
    required this.id,
    required this.title,
    required this.status,
    required this.auditorId,
    required this.auditorName,
    required this.regulationTitle,
    required this.regulationVersion,
    required this.periodStart,
    required this.periodEnd,
    this.questionCount = 0,
    this.answeredCount = 0,
    this.nonconformingCount = 0,
    this.complianceRate,
    this.plannedDate,
  });

  final int id;
  final String title;

  /// Planned, In Progress, Completed or Closed.
  final String status;
  final int auditorId;
  final String auditorName;
  final String regulationTitle;
  final String regulationVersion;
  final String periodStart;
  final String periodEnd;
  final int questionCount;
  final int answeredCount;
  final int nonconformingCount;
  final double? complianceRate;
  final String? plannedDate;

  factory AuditSummary.fromJson(Map<String, dynamic> json) => AuditSummary(
        id: json['audit_id'] as int,
        title: json['title'] as String,
        status: json['status'] as String,
        auditorId: json['auditor_id'] as int,
        auditorName: json['auditor_name'] as String? ?? '',
        regulationTitle: json['regulation_title'] as String? ?? '',
        regulationVersion: json['regulation_version'] as String? ?? '',
        periodStart: _day(json['period_start']) ?? '',
        periodEnd: _day(json['period_end']) ?? '',
        questionCount: _int(json['question_count']),
        answeredCount: _int(json['answered_count']),
        nonconformingCount: _int(json['nonconforming_count']),
        complianceRate: _double(json['compliance_rate']),
        plannedDate: _day(json['planned_date']),
      );
}

class AuditDetail {
  const AuditDetail({
    required this.audit,
    required this.questions,
    required this.findings,
    required this.total,
    required this.answered,
    required this.compliant,
    required this.nonconforming,
    required this.notApplicable,
    this.complianceRate,
  });

  final AuditSummary audit;
  final List<AuditQuestion> questions;
  final List<Finding> findings;
  final int total;
  final int answered;
  final int compliant;
  final int nonconforming;
  final int notApplicable;
  final double? complianceRate;

  factory AuditDetail.fromJson(Map<String, dynamic> json) {
    final summary = _map(json['summary']);
    return AuditDetail(
      audit: AuditSummary.fromJson(json['audit'] as Map<String, dynamic>),
      questions: _list(json['questions'], AuditQuestion.fromJson),
      findings: _list(json['findings'], Finding.fromJson),
      total: _int(summary['total']),
      answered: _int(summary['answered']),
      compliant: _int(summary['compliant']),
      nonconforming: _int(summary['nonconforming']),
      notApplicable: _int(summary['not_applicable']),
      complianceRate: _double(summary['compliance_rate']),
    );
  }
}

class Finding {
  const Finding({
    required this.id,
    required this.question,
    required this.clauseNo,
    required this.severity,
    required this.description,
    required this.capa,
  });

  final int id;
  final String question;
  final String clauseNo;

  /// major, minor or observation.
  final String severity;
  final String description;
  final List<CapaTask> capa;

  factory Finding.fromJson(Map<String, dynamic> json) => Finding(
        id: json['finding_id'] as int,
        question: json['question'] as String? ?? '',
        clauseNo: json['clause_no'] as String? ?? '',
        severity: json['severity'] as String,
        description: json['description'] as String,
        capa: _list(json['capa'], CapaTask.fromJson),
      );
}

// --- CAPA (DÖF) tasks ------------------------------------------------------------

class CapaUpdate {
  const CapaUpdate(
      {required this.note,
      this.authorName,
      this.stateFrom,
      this.stateTo,
      this.createdAt});

  final String note;
  final String? authorName;
  final String? stateFrom;
  final String? stateTo;
  final DateTime? createdAt;

  factory CapaUpdate.fromJson(Map<String, dynamic> json) => CapaUpdate(
        note: json['note'] as String,
        authorName: json['author_name'] as String?,
        stateFrom: json['state_from'] as String?,
        stateTo: json['state_to'] as String?,
        createdAt: _date(json['created_at']),
      );
}

class CapaTask {
  const CapaTask({
    required this.id,
    required this.rootCause,
    required this.action,
    required this.state,
    required this.suggestedBy,
    this.ownerId,
    this.ownerName,
    this.dueDate,
    this.overdue = false,
    this.dueSoon = false,
    this.auditId,
    this.auditTitle,
    this.auditorId,
    this.clauseNo,
    this.severity,
    this.findingDescription,
    this.updates = const [],
    this.evidence = const [],
  });

  final int id;
  final String rootCause;
  final String action;

  /// Open, In Progress, Completed, Verified or Reopened.
  final String state;
  final String suggestedBy;
  final int? ownerId;
  final String? ownerName;
  final String? dueDate;
  final bool overdue;
  final bool dueSoon;
  final int? auditId;
  final String? auditTitle;
  final int? auditorId;
  final String? clauseNo;
  final String? severity;
  final String? findingDescription;
  final List<CapaUpdate> updates;
  final List<EvidenceFile> evidence;

  bool get isVerified => state == 'Verified';

  /// The state the owner can move the task to next, if any.
  String? get nextOwnerState => switch (state) {
        'Open' || 'Reopened' => 'In Progress',
        'In Progress' => 'Completed',
        _ => null,
      };

  factory CapaTask.fromJson(Map<String, dynamic> json) => CapaTask(
        id: json['capa_id'] as int,
        rootCause: json['root_cause'] as String,
        action: json['action'] as String,
        state: json['state'] as String,
        suggestedBy: json['suggested_by'] as String? ?? '',
        ownerId: json['owner_id'] as int?,
        ownerName: json['owner_name'] as String?,
        dueDate: _day(json['due_date']),
        overdue: json['overdue'] as bool? ?? false,
        dueSoon: json['due_soon'] as bool? ?? false,
        auditId: json['audit_id'] as int?,
        auditTitle: json['audit_title'] as String?,
        auditorId: json['auditor_id'] as int?,
        clauseNo: json['clause_no'] as String?,
        severity: json['severity'] as String?,
        findingDescription: json['finding_description'] as String?,
        updates: _list(json['updates'], CapaUpdate.fromJson),
        evidence: _list(json['evidence'], EvidenceFile.fromJson),
      );
}
