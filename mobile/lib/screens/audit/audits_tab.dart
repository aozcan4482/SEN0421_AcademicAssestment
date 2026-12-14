import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import 'audit_screen.dart';
import 'create_audit_screen.dart';

/// Audits: administrators see and plan all audits, auditors their own.
class AuditsTab extends StatefulWidget {
  const AuditsTab({super.key});

  @override
  State<AuditsTab> createState() => _AuditsTabState();
}

class _AuditsTabState extends State<AuditsTab> {
  List<AuditSummary>? _items;
  String? _error;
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
      final items = await AppServices.of(context).audit.listAudits();
      if (mounted) {
        setState(() {
          _items = items;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _open(int id) async {
    await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => AuditScreen(auditId: id)));
    if (mounted) _load();
  }

  Future<void> _create() async {
    final created = await Navigator.of(context).push(
        MaterialPageRoute<AuditDetail>(
            builder: (_) => const CreateAuditScreen()));
    if (created == null || !mounted) return;
    await _load();
    if (mounted) await _open(created.audit.id);
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = AppServices.of(context).auth.currentUser?.isAdmin ?? false;
    return Scaffold(
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              heroTag: 'new-audit',
              onPressed: _create,
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
              icon: const Icon(Icons.add),
              label: const Text('Plan audit'),
            )
          : null,
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _body(isAdmin)),
    );
  }

  Widget _body(bool isAdmin) {
    final items = _items;
    if (items == null) {
      return _error == null
          ? const Center(
              child: CircularProgressIndicator(color: AppColors.primary))
          : MessageView(
              icon: Icons.cloud_off,
              text: _error!,
              actionLabel: 'Try again',
              onAction: _load);
    }
    if (items.isEmpty) {
      return MessageView(
          icon: Icons.fact_check_outlined,
          text: isAdmin
              ? 'No audits yet. Plan one with an approved question set.'
              : 'No audits are assigned to you.');
    }
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
      children: [
        for (final a in items)
          AuditCard(
            onTap: () => _open(a.id),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(a.title,
                          style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              color: AppColors.text)),
                    ),
                    auditStatusBadge(a.status),
                  ],
                ),
                const SizedBox(height: 4),
                Text('${a.regulationTitle} (v${a.regulationVersion})',
                    style: grey),
                Text(
                    'Period ${a.periodStart} – ${a.periodEnd} • auditor ${a.auditorName}',
                    style: grey),
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: a.questionCount == 0
                        ? 0
                        : a.answeredCount / a.questionCount,
                    minHeight: 4,
                    backgroundColor: Colors.grey.shade200,
                    valueColor:
                        const AlwaysStoppedAnimation<Color>(AppColors.success),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '${a.answeredCount}/${a.questionCount} answered • '
                  '${a.nonconformingCount} nonconforming'
                  '${a.complianceRate == null ? '' : ' • compliance ${a.complianceRate!.toStringAsFixed(1)}%'}',
                  style: grey,
                ),
              ],
            ),
          ),
      ],
    );
  }
}
