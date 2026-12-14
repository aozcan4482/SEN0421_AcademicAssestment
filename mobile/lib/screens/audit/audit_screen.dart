import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/file_actions.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import 'capa_screen.dart';

/// One audit: progress, questions with answers, findings and CAPA tasks.
/// The assigned auditor conducts it: start, run the automatic checks,
/// answer manual questions with evidence, complete and finally close.
class AuditScreen extends StatefulWidget {
  const AuditScreen({super.key, required this.auditId});

  final int auditId;

  @override
  State<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends State<AuditScreen> {
  AuditDetail? _detail;
  String? _error;
  bool _busy = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      _load();
    }
  }

  Future<void> _load() async {
    try {
      final d = await AppServices.of(context).audit.getAudit(widget.auditId);
      if (mounted) {
        setState(() {
          _detail = d;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  bool get _isAuditor =>
      _detail != null &&
      AppServices.of(context).auth.currentUser?.id == _detail!.audit.auditorId;

  Future<void> _run(Future<void> Function() action, [String? success]) async {
    setState(() => _busy = true);
    try {
      await action();
      if (mounted && success != null) showMessage(context, success);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (mounted) await _load();
  }

  Future<void> _complete() async {
    final audit = AppServices.of(context).audit;
    final ok = await confirmAction(context,
        title: 'Complete audit?',
        message: 'Answers can no longer be changed. Every nonconforming answer '
            'becomes a finding with a CAPA task.',
        confirmLabel: 'Complete');
    if (!ok || !mounted) return;
    await _run(() => audit.completeAudit(widget.auditId), 'Audit completed.');
  }

  Future<void> _report() async {
    final audit = AppServices.of(context).audit;
    setState(() => _busy = true);
    try {
      final bytes = await audit.auditReport(widget.auditId);
      final path =
          await saveDocument('audit-report-${widget.auditId}.pdf', bytes);
      if (mounted && path != null) showMessage(context, 'Report saved.');
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openQuestion(AuditQuestion q) async {
    final d = _detail!;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _AnswerSheet(
        auditId: d.audit.id,
        question: q,
        editable: _isAuditor && d.audit.status == 'In Progress' && !q.isAuto,
      ),
    );
    // Answers and evidence may have changed while the sheet was open.
    if (mounted) await _load();
  }

  Future<void> _setSeverity(Finding f) async {
    final audit = AppServices.of(context).audit;
    final severity = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: const Text('Severity'),
        children: [
          for (final s in const ['major', 'minor', 'observation'])
            SimpleDialogOption(
              onPressed: () => Navigator.of(context).pop(s),
              child: Row(children: [
                severityBadge(s),
                if (s == f.severity) const Icon(Icons.check, size: 16)
              ]),
            ),
        ],
      ),
    );
    if (severity == null || severity == f.severity || !mounted) return;
    await _run(() => audit.updateFinding(f.id, severity: severity));
  }

  Future<void> _openCapa(int capaId) async {
    await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => CapaScreen(capaId: capaId)));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_detail?.audit.title ?? 'Audit',
            overflow: TextOverflow.ellipsis),
        actions: [
          if (_detail != null &&
              (_detail!.audit.status == 'Completed' ||
                  _detail!.audit.status == 'Closed'))
            IconButton(
              tooltip: 'Save report (PDF)',
              onPressed: _busy ? null : _report,
              icon: const Icon(Icons.picture_as_pdf_outlined),
            ),
        ],
      ),
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _body()),
    );
  }

  Widget _actions(AuditDetail d) {
    final audit = AppServices.of(context).audit;
    final status = d.audit.status;
    if (!_isAuditor) {
      return Text(
        status == 'Planned'
            ? 'Waiting for ${d.audit.auditorName} to start the audit.'
            : 'Conducted by ${d.audit.auditorName}.',
        style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
      );
    }
    final buttons = <Widget>[
      if (status == 'Planned')
        ElevatedButton.icon(
          onPressed: _busy
              ? null
              : () =>
                  _run(() => audit.startAudit(d.audit.id), 'Audit started.'),
          icon: const Icon(Icons.play_arrow),
          label: const Text('Start audit'),
        ),
      if (status == 'In Progress') ...[
        OutlinedButton.icon(
          onPressed: _busy
              ? null
              : () => _run(() => audit.runChecks(d.audit.id),
                  'Automatic checks completed.'),
          icon: const Icon(Icons.bolt),
          label: const Text('Run automatic checks'),
        ),
        ElevatedButton.icon(
          onPressed: _busy || d.answered < d.total ? null : _complete,
          icon: const Icon(Icons.flag),
          label: const Text('Complete'),
        ),
      ],
      if (status == 'Completed')
        ElevatedButton.icon(
          onPressed: _busy
              ? null
              : () => _run(() => audit.closeAudit(d.audit.id), 'Audit closed.'),
          icon: const Icon(Icons.lock_outline),
          label: const Text('Close audit'),
        ),
    ];
    return Wrap(spacing: 8, runSpacing: 8, children: buttons);
  }

  Widget _body() {
    final d = _detail;
    if (d == null) {
      return _error == null
          ? const Center(
              child: CircularProgressIndicator(color: AppColors.primary))
          : MessageView(
              icon: Icons.cloud_off,
              text: _error!,
              actionLabel: 'Try again',
              onAction: _load);
    }
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        AuditCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                Expanded(
                  child: Text(
                      '${d.audit.regulationTitle} (v${d.audit.regulationVersion})',
                      style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
                auditStatusBadge(d.audit.status),
              ]),
              const SizedBox(height: 4),
              Text(
                  'Scope: projects examined ${d.audit.periodStart} – ${d.audit.periodEnd}',
                  style: grey),
              Text('Auditor: ${d.audit.auditorName}', style: grey),
              const SizedBox(height: 10),
              Row(
                children: [
                  _Stat('Answered', '${d.answered}/${d.total}'),
                  _Stat('Compliant', '${d.compliant}'),
                  _Stat('Nonconf.', '${d.nonconforming}'),
                  _Stat(
                      'Compliance',
                      d.complianceRate == null
                          ? '–'
                          : '${d.complianceRate!.toStringAsFixed(1)}%'),
                ],
              ),
              const SizedBox(height: 10),
              _actions(d),
            ],
          ),
        ),
        if (d.findings.isNotEmpty) ...[
          const SizedBox(height: 8),
          SectionLabel('Findings (${d.findings.length})'),
          for (final f in d.findings)
            AuditCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    Text('Clause ${f.clauseNo}',
                        style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: AppColors.primary)),
                    const SizedBox(width: 8),
                    InkWell(
                      onTap: _isAuditor && d.audit.status != 'Closed'
                          ? () => _setSeverity(f)
                          : null,
                      child: severityBadge(f.severity),
                    ),
                  ]),
                  const SizedBox(height: 6),
                  Text(f.description, style: const TextStyle(fontSize: 13)),
                  for (final c in f.capa)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      leading: const Icon(Icons.build_circle_outlined),
                      title: Text(c.action,
                          maxLines: 2, overflow: TextOverflow.ellipsis),
                      subtitle: Text(
                          '${c.ownerName ?? 'No owner'} • due ${c.dueDate ?? '–'}${c.overdue ? ' • overdue' : ''}'),
                      trailing: capaStateBadge(c.state),
                      onTap: () => _openCapa(c.id),
                    ),
                ],
              ),
            ),
        ],
        const SizedBox(height: 8),
        const SectionLabel('Questions'),
        for (final q in d.questions)
          AuditCard(
            onTap: () => _openQuestion(q),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(q.isAuto ? Icons.bolt : Icons.person_search,
                    size: 18,
                    color: q.isAuto ? AppColors.success : AppColors.locked),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                          'Clause ${q.clauseNo} • ${q.isAuto ? q.checkType : 'manual'}',
                          style: TextStyle(
                              fontSize: 11, color: Colors.grey.shade600)),
                      Text(q.text, style: const TextStyle(fontSize: 13)),
                      if (q.evidence.isNotEmpty)
                        Text('${q.evidence.length} evidence file(s)',
                            style: grey),
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                resultBadge(q.result),
              ],
            ),
          ),
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        children: [
          Text(value,
              style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: AppColors.text)),
          Text(label,
              style: TextStyle(fontSize: 11, color: Colors.grey.shade600)),
        ],
      ),
    );
  }
}

/// Bottom sheet: details of an automatic result, or the auditor's answer
/// to a manual question with evidence files.
class _AnswerSheet extends StatefulWidget {
  const _AnswerSheet(
      {required this.auditId, required this.question, required this.editable});

  final int auditId;
  final AuditQuestion question;
  final bool editable;

  @override
  State<_AnswerSheet> createState() => _AnswerSheetState();
}

class _AnswerSheetState extends State<_AnswerSheet> {
  late String? _result = widget.question.result;
  late final _note = TextEditingController(text: widget.question.note ?? '');
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_result == null) return;
    final audit = AppServices.of(context).audit;
    setState(() => _busy = true);
    try {
      await audit.answer(widget.auditId, widget.question.id,
          result: _result!, note: _note.text);
      if (mounted) Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _attach() async {
    final audit = AppServices.of(context).audit;
    final file = await pickDocument();
    if (file == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await audit.addAnswerEvidence(widget.auditId, widget.question.id,
          fileName: file.name, bytes: file.bytes);
      if (mounted) showMessage(context, '${file.name} attached.');
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = widget.question;
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    return Padding(
      padding: EdgeInsets.fromLTRB(
          20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Clause ${q.clauseNo}', style: grey),
            const SizedBox(height: 4),
            Text(q.text,
                style:
                    const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            if (q.isAuto) ...[
              Row(children: [
                resultBadge(q.result),
                const SizedBox(width: 8),
                Text(q.checkType ?? '', style: grey)
              ]),
              const SizedBox(height: 8),
              Text(
                q.result == null
                    ? 'Run the automatic checks to answer this question.'
                    : '${q.details['evaluated'] ?? 0} record(s) evaluated, '
                        '${q.violationCount} violation(s).',
                style: const TextStyle(fontSize: 13),
              ),
              if (q.violationCount > 0) ...[
                const SizedBox(height: 6),
                for (final v
                    in (q.details['violations'] as List<dynamic>).take(20))
                  Text(
                      '• ${(v as Map<String, dynamic>).entries.map((e) => '${e.key}: ${e.value}').join(', ')}',
                      style: grey),
              ],
            ] else ...[
              Wrap(
                spacing: 8,
                children: [
                  for (final r in const [
                    'compliant',
                    'nonconforming',
                    'not_applicable'
                  ])
                    ChoiceChip(
                      label: Text(switch (r) {
                        'compliant' => 'Compliant',
                        'nonconforming' => 'Nonconforming',
                        _ => 'Not applicable',
                      }),
                      selected: _result == r,
                      onSelected: widget.editable
                          ? (_) => setState(() => _result = r)
                          : null,
                    ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _note,
                enabled: widget.editable,
                minLines: 2,
                maxLines: 5,
                maxLength: 2000,
                decoration: const InputDecoration(
                    labelText: 'Note',
                    hintText: 'What did you check? What is missing?'),
              ),
            ],
            const SizedBox(height: 4),
            Text('Evidence', style: grey),
            if (q.evidence.isEmpty) Text('No files.', style: grey),
            for (final e in q.evidence)
              Text('• ${e.name} (${(e.size / 1024).toStringAsFixed(0)} KB)',
                  style: const TextStyle(fontSize: 13)),
            if (widget.editable) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  OutlinedButton.icon(
                    onPressed: _busy ? null : _attach,
                    icon: const Icon(Icons.attach_file),
                    label: const Text('Attach file'),
                  ),
                  const Spacer(),
                  ElevatedButton(
                    onPressed: _busy || _result == null ? null : _save,
                    child: const Text('Save answer'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
