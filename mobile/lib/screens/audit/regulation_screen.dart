import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/formatters.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import 'question_set_screen.dart';

/// A regulation: its question sets and the clauses found in the text.
class RegulationScreen extends StatefulWidget {
  const RegulationScreen(
      {super.key, required this.regulationId, required this.title});

  final int regulationId;
  final String title;

  @override
  State<RegulationScreen> createState() => _RegulationScreenState();
}

class _RegulationScreenState extends State<RegulationScreen> {
  RegulationDetail? _detail;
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
      final d = await AppServices.of(context)
          .audit
          .getRegulation(widget.regulationId);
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

  Future<void> _openSet(int setId) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => QuestionSetScreen(setId: setId)));
    if (mounted) _load();
  }

  Future<void> _generate() async {
    final audit = AppServices.of(context).audit;
    setState(() => _busy = true);
    try {
      final set = await audit.generateQuestionSet(widget.regulationId);
      if (!mounted) return;
      showMessage(context,
          '${set.questions.length} questions generated. Review them before approval.');
      await _load();
      if (mounted) await _openSet(set.info.id);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar:
          AppBar(title: Text(widget.title, overflow: TextOverflow.ellipsis)),
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _body()),
    );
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
              Text(d.regulation.title,
                  style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: AppColors.text)),
              const SizedBox(height: 4),
              Text(
                  'Version ${d.regulation.version}'
                  '${d.regulation.effectiveDate == null ? '' : ' • effective ${d.regulation.effectiveDate}'}',
                  style: grey),
              Text('Uploaded ${formatDateTime(d.regulation.uploadedAt)}',
                  style: grey),
            ],
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            const Expanded(child: SectionLabel('Question sets')),
            TextButton.icon(
              onPressed: _busy ? null : _generate,
              icon: _busy
                  ? const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.auto_awesome, size: 18),
              label: Text(_busy ? 'Generating…' : 'Generate with AI'),
            ),
          ],
        ),
        if (d.questionSets.isEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(
                'No question set yet. The AI turns the clauses into audit questions; '
                'you review and approve them.',
                style: grey),
          ),
        for (final s in d.questionSets)
          AuditCard(
            onTap: () => _openSet(s.id),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Set #${s.id} • ${s.questionCount} questions',
                          style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text(
                          '${s.aiProvider ?? ''} ${s.aiModel ?? ''} • ${formatDateTime(s.generatedAt)}',
                          style: grey),
                    ],
                  ),
                ),
                auditStatusBadge(s.status),
              ],
            ),
          ),
        const SizedBox(height: 8),
        SectionLabel('Clauses (${d.clauses.length})'),
        for (final c in d.clauses)
          Card(
            color: Colors.white,
            margin: const EdgeInsets.only(bottom: 6),
            child: ExpansionTile(
              title: Text(c.label,
                  style: const TextStyle(
                      fontSize: 13, fontWeight: FontWeight.w600)),
              childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              children: [
                Align(
                    alignment: Alignment.centerLeft,
                    child: Text(c.text,
                        style: const TextStyle(fontSize: 13, height: 1.4))),
              ],
            ),
          ),
      ],
    );
  }
}
