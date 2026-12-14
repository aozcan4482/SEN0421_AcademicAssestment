import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';
import 'capa_screen.dart';

/// CAPA (DÖF) tasks. Administrators see all tasks or only those they own;
/// auditors see the tasks of their audits. Overdue tasks are highlighted.
class CapaTab extends StatefulWidget {
  const CapaTab({super.key});

  @override
  State<CapaTab> createState() => _CapaTabState();
}

class _CapaTabState extends State<CapaTab> {
  bool _mine = true;
  bool _overdue = false;
  List<CapaTask>? _items;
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

  bool get _isAdmin =>
      AppServices.of(context).auth.currentUser?.isAdmin ?? false;

  Future<void> _load() async {
    try {
      final items = await AppServices.of(context)
          .audit
          .listCapa(mine: _isAdmin && _mine, overdue: _overdue);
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

  void _filter(VoidCallback change) {
    setState(() {
      change();
      _items = null;
    });
    _load();
  }

  Future<void> _open(int id) async {
    await Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => CapaScreen(capaId: id)));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Wrap(
            spacing: 8,
            children: [
              if (_isAdmin)
                FilterChip(
                  label: const Text('Assigned to me'),
                  selected: _mine,
                  onSelected: (v) => _filter(() => _mine = v),
                ),
              FilterChip(
                label: const Text('Overdue'),
                selected: _overdue,
                onSelected: (v) => _filter(() => _overdue = v),
              ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
              color: AppColors.primary, onRefresh: _load, child: _body()),
        ),
      ],
    );
  }

  Widget _body() {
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
      return const MessageView(icon: Icons.task_alt, text: 'No CAPA tasks.');
    }
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        for (final t in items)
          AuditCard(
            onTap: () => _open(t.id),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  Expanded(
                    child: Text(t.auditTitle ?? '',
                        style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                  capaStateBadge(t.state),
                ]),
                const SizedBox(height: 4),
                Text(t.action,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13)),
                const SizedBox(height: 6),
                Row(children: [
                  if (t.severity != null) severityBadge(t.severity!),
                  const SizedBox(width: 8),
                  Expanded(
                      child: Text(
                          'Clause ${t.clauseNo} • ${t.ownerName ?? 'no owner'} • due ${t.dueDate ?? '–'}',
                          style: grey)),
                  if (t.overdue)
                    const StatusBadge(
                        label: 'Overdue',
                        color: AppColors.primary,
                        icon: Icons.alarm)
                  else if (t.dueSoon)
                    const StatusBadge(
                        label: 'Due soon',
                        color: AppColors.pending,
                        icon: Icons.schedule),
                ]),
              ],
            ),
          ),
      ],
    );
  }
}
