import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';

/// Review of an AI-generated question set: edit, add and remove questions,
/// then approve. An approved set is read-only.
class QuestionSetScreen extends StatefulWidget {
  const QuestionSetScreen({super.key, required this.setId});

  final int setId;

  @override
  State<QuestionSetScreen> createState() => _QuestionSetScreenState();
}

class _QuestionSetScreenState extends State<QuestionSetScreen> {
  QuestionSetDetail? _detail;
  List<Clause> _clauses = const [];
  List<CheckType> _checks = const [];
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
    final audit = AppServices.of(context).audit;
    try {
      final detail = await audit.getQuestionSet(widget.setId);
      if (_checks.isEmpty) _checks = await audit.checkTypes();
      final regulationId = detail.info.regulationId;
      if (_clauses.isEmpty && regulationId != null) {
        _clauses = (await audit.getRegulation(regulationId)).clauses;
      }
      if (mounted) {
        setState(() {
          _detail = detail;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _run(Future<void> Function() action, String success) async {
    setState(() => _busy = true);
    try {
      await action();
      if (mounted) showMessage(context, success);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (mounted) await _load();
  }

  Future<void> _edit(AuditQuestion? q) async {
    final audit = AppServices.of(context).audit;
    final result = await showDialog<Map<String, Object?>>(
      context: context,
      builder: (_) =>
          _QuestionDialog(question: q, clauses: _clauses, checks: _checks),
    );
    if (result == null || !mounted) return;
    await _run(
      () => q == null
          ? audit.addQuestion(widget.setId, result)
          : audit.updateQuestion(widget.setId, q.id, result),
      q == null ? 'Question added.' : 'Question updated.',
    );
  }

  Future<void> _delete(AuditQuestion q) async {
    final audit = AppServices.of(context).audit;
    final ok = await confirmAction(context,
        title: 'Remove question?', message: q.text, confirmLabel: 'Remove');
    if (!ok || !mounted) return;
    await _run(
        () => audit.deleteQuestion(widget.setId, q.id), 'Question removed.');
  }

  Future<void> _approve() async {
    final audit = AppServices.of(context).audit;
    final ok = await confirmAction(context,
        title: 'Approve question set?',
        message:
            'An approved set can no longer be changed. Audits can then be planned with it.',
        confirmLabel: 'Approve');
    if (!ok || !mounted) return;
    await _run(
        () => audit.approveQuestionSet(widget.setId), 'Question set approved.');
  }

  @override
  Widget build(BuildContext context) {
    final d = _detail;
    final draft = d != null && !d.info.isApproved;
    return Scaffold(
      appBar: AppBar(
        title: Text('Question set #${widget.setId}'),
        actions: [
          if (draft)
            TextButton(
                onPressed: _busy ? null : _approve,
                child: const Text('Approve')),
        ],
      ),
      floatingActionButton: draft
          ? FloatingActionButton(
              heroTag: 'add-question',
              onPressed: _busy ? null : () => _edit(null),
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
              child: const Icon(Icons.add),
            )
          : null,
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _body(draft)),
    );
  }

  Widget _body(bool draft) {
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
    final sections = <String, List<AuditQuestion>>{};
    for (final q in d.questions) {
      sections.putIfAbsent(q.section, () => []).add(q);
    }
    final auto = d.questions.where((q) => q.isAuto).length;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                '${d.questions.length} questions • $auto automatic • '
                '${d.questions.length - auto} manual',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade700),
              ),
            ),
            auditStatusBadge(d.info.status),
          ],
        ),
        if (draft)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
                'Generated by ${d.info.aiProvider} (${d.info.aiModel}). Check every question '
                'against its clause before approving.',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
          ),
        const SizedBox(height: 12),
        for (final entry in sections.entries) ...[
          SectionLabel(entry.key),
          for (final q in entry.value)
            AuditCard(
              onTap: draft ? () => _edit(q) : null,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text('Clause ${q.clauseNo}',
                          style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: AppColors.primary)),
                      const SizedBox(width: 8),
                      q.isAuto
                          ? StatusBadge(
                              label: q.checkType ?? 'auto',
                              color: AppColors.success,
                              icon: Icons.bolt)
                          : const StatusBadge(
                              label: 'Manual',
                              color: AppColors.locked,
                              icon: Icons.person_search),
                      const Spacer(),
                      if (draft)
                        IconButton(
                          tooltip: 'Remove',
                          visualDensity: VisualDensity.compact,
                          onPressed: _busy ? null : () => _delete(q),
                          icon: const Icon(Icons.delete_outline, size: 20),
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(q.text,
                      style: const TextStyle(fontSize: 13, height: 1.35)),
                  if (q.parameters.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                          q.parameters.entries
                              .map((e) => '${e.key}: ${e.value}')
                              .join(', '),
                          style: TextStyle(
                              fontSize: 11, color: Colors.grey.shade600)),
                    ),
                ],
              ),
            ),
        ],
      ],
    );
  }
}

/// Add or edit a question. Returns the fields to send, or null on cancel.
class _QuestionDialog extends StatefulWidget {
  const _QuestionDialog(
      {required this.question, required this.clauses, required this.checks});

  final AuditQuestion? question;
  final List<Clause> clauses;
  final List<CheckType> checks;

  @override
  State<_QuestionDialog> createState() => _QuestionDialogState();
}

class _QuestionDialogState extends State<_QuestionDialog> {
  final _formKey = GlobalKey<FormState>();
  late final _text = TextEditingController(text: widget.question?.text ?? '');
  late final _section =
      TextEditingController(text: widget.question?.section ?? 'General');
  late int? _clauseId = widget.question?.clauseId ??
      (widget.clauses.isEmpty ? null : widget.clauses.first.id);
  late bool _auto = widget.question?.isAuto ?? false;
  late String? _check = widget.question?.checkType;
  late final Map<String, TextEditingController> _params = {
    for (final c in widget.checks)
      for (final p in c.parameters.keys)
        p: TextEditingController(
            text: widget.question?.parameters[p]?.toString() ?? ''),
  };

  @override
  void dispose() {
    _text.dispose();
    _section.dispose();
    for (final c in _params.values) {
      c.dispose();
    }
    super.dispose();
  }

  CheckType? get _checkType {
    for (final c in widget.checks) {
      if (c.name == _check) return c;
    }
    return null;
  }

  void _save() {
    if (!_formKey.currentState!.validate()) return;
    final result = <String, Object?>{
      'text': _text.text.trim(),
      'section': _section.text.trim(),
      'mode': _auto ? 'auto' : 'manual',
      if (_clauseId != null) 'clause_id': _clauseId,
    };
    if (_auto && _checkType != null) {
      result['check_type'] = _checkType!.name;
      result['parameters'] = {
        for (final p in _checkType!.parameters.keys)
          p: int.parse(_params[p]!.text.trim()),
      };
    }
    Navigator.of(context).pop(result);
  }

  @override
  Widget build(BuildContext context) {
    final check = _checkType;
    return AlertDialog(
      title: Text(widget.question == null ? 'New question' : 'Edit question'),
      content: SizedBox(
        width: double.maxFinite,
        child: Form(
          key: _formKey,
          child: ListView(
            shrinkWrap: true,
            children: [
              if (widget.clauses.isNotEmpty) ...[
                const Text('Clause', style: TextStyle(fontSize: 12)),
                Wrap(
                  spacing: 6,
                  children: [
                    for (final c in widget.clauses)
                      ChoiceChip(
                        label: Text(c.clauseNo),
                        tooltip: c.label,
                        selected: _clauseId == c.id,
                        onSelected: (_) => setState(() => _clauseId = c.id),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
              ],
              TextFormField(
                controller: _text,
                minLines: 2,
                maxLines: 5,
                maxLength: 1000,
                decoration: const InputDecoration(labelText: 'Question'),
                validator: (v) => (v ?? '').trim().length < 10
                    ? 'At least 10 characters'
                    : null,
              ),
              TextFormField(
                controller: _section,
                decoration: const InputDecoration(labelText: 'Section'),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Required' : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Automatic check'),
                subtitle: const Text('Answered from system data'),
                value: _auto,
                onChanged: (v) => setState(() => _auto = v),
              ),
              if (_auto) ...[
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    for (final c in widget.checks)
                      ChoiceChip(
                        label:
                            Text(c.name, style: const TextStyle(fontSize: 11)),
                        tooltip: c.description,
                        selected: _check == c.name,
                        onSelected: (_) => setState(() => _check = c.name),
                      ),
                  ],
                ),
                if (check != null) ...[
                  const SizedBox(height: 6),
                  Text(check.description,
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade600)),
                  for (final p in check.parameters.entries)
                    TextFormField(
                      controller: _params[p.key],
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                          labelText:
                              '${p.key} (${p.value.min}–${p.value.max})'),
                      validator: (v) {
                        final n = int.tryParse((v ?? '').trim());
                        return n == null || n < p.value.min || n > p.value.max
                            ? '${p.value.min}–${p.value.max}'
                            : null;
                      },
                    ),
                ] else
                  const Text('Choose a check type.',
                      style: TextStyle(fontSize: 12, color: AppColors.primary)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        ElevatedButton(
            onPressed: _auto && check == null ? null : _save,
            child: const Text('Save')),
      ],
    );
  }
}
