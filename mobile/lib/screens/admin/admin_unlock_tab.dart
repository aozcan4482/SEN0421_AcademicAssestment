import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/admin.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/formatters.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';

/// Unlock requests of jury members: approve to reopen the scores, or
/// reject with a note.
class AdminUnlockTab extends StatefulWidget {
  const AdminUnlockTab({super.key});

  @override
  State<AdminUnlockTab> createState() => _AdminUnlockTabState();
}

class _AdminUnlockTabState extends State<AdminUnlockTab> {
  static const _filters = {
    'Pending': 'Pending',
    'Approved': 'Approved',
    'Rejected': 'Rejected',
    'All': null,
  };

  String _filter = 'Pending';
  List<UnlockRequest>? _requests;
  String? _error;
  int? _busyId;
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
      final requests = await AppServices.of(context)
          .admin
          .listUnlockRequests(status: _filters[_filter]);
      if (!mounted) return;
      setState(() {
        _requests = requests;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _approve(UnlockRequest r) async {
    final admin = AppServices.of(context).admin;
    final note = await askForText(
      context,
      title: 'Approve request',
      label: 'Note (optional)',
      hint: 'Visible to the jury member',
      confirmLabel: 'Approve',
    );
    if (note == null || !mounted) return;
    await _act(r, () => admin.approveUnlock(r.id, note: note),
        'Approved. The scores of ${r.studentName} are reopened.');
  }

  Future<void> _reject(UnlockRequest r) async {
    final admin = AppServices.of(context).admin;
    final note = await askForText(
      context,
      title: 'Reject request',
      label: 'Reason',
      hint: 'Tell the jury member why',
      confirmLabel: 'Reject',
      minLength: 5,
    );
    if (note == null || !mounted) return;
    await _act(r, () => admin.rejectUnlock(r.id, note), 'Request rejected.');
  }

  Future<void> _act(
      UnlockRequest r, Future<void> Function() action, String success) async {
    setState(() => _busyId = r.id);
    try {
      await action();
      if (mounted) showMessage(context, success);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Row(
            children: [
              for (final f in _filters.keys)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(f),
                    selected: _filter == f,
                    onSelected: (_) {
                      setState(() {
                        _filter = f;
                        _requests = null;
                      });
                      _load();
                    },
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
              color: AppColors.primary, onRefresh: _load, child: _buildList()),
        ),
      ],
    );
  }

  Widget _buildList() {
    final requests = _requests;
    if (requests == null) {
      if (_error == null) {
        return const Center(
            child: CircularProgressIndicator(color: AppColors.primary));
      }
      return MessageView(
          icon: Icons.cloud_off,
          text: _error!,
          actionLabel: 'Try again',
          onAction: _load);
    }
    if (requests.isEmpty) {
      return MessageView(
          icon: Icons.task_alt,
          text: _filter == 'Pending'
              ? 'No requests are waiting for a decision.'
              : 'No requests.');
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        for (final r in requests)
          _RequestCard(
            request: r,
            busy: _busyId == r.id,
            onApprove: () => _approve(r),
            onReject: () => _reject(r),
          ),
      ],
    );
  }
}

class _RequestCard extends StatelessWidget {
  const _RequestCard({
    required this.request,
    required this.busy,
    required this.onApprove,
    required this.onReject,
  });

  final UnlockRequest request;
  final bool busy;
  final VoidCallback onApprove;
  final VoidCallback onReject;

  @override
  Widget build(BuildContext context) {
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    final color = switch (request.status) {
      'Approved' => AppColors.success,
      'Rejected' => AppColors.primary,
      _ => AppColors.pending,
    };
    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(request.projectName,
                      style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: AppColors.text)),
                ),
                StatusBadge(label: request.status, color: color),
              ],
            ),
            const SizedBox(height: 4),
            Text('${request.juryName} → ${request.studentName}', style: grey),
            Text(formatDateTime(request.requestedAt), style: grey),
            const SizedBox(height: 8),
            Text('“${request.reason}”',
                style: const TextStyle(fontSize: 13, height: 1.4)),
            if (request.resolutionNote != null) ...[
              const SizedBox(height: 6),
              Text('Note: ${request.resolutionNote}', style: grey),
            ],
            if (request.isPending) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                        onPressed: busy ? null : onReject,
                        child: const Text('Reject')),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                        onPressed: busy ? null : onApprove,
                        child: const Text('Approve')),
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
