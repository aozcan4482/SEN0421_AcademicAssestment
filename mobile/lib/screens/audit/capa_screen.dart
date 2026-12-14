import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/file_actions.dart';
import '../../utils/formatters.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';
import '../../widgets/user_picker.dart';

/// A CAPA (DÖF) task: plan (root cause, action, owner, due date), progress
/// notes and evidence. The owner moves it to In Progress and Completed;
/// the auditor verifies or reopens it.
class CapaScreen extends StatefulWidget {
  const CapaScreen({super.key, required this.capaId});

  final int capaId;

  @override
  State<CapaScreen> createState() => _CapaScreenState();
}

class _CapaScreenState extends State<CapaScreen> {
  CapaTask? _task;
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
      final t = await AppServices.of(context).audit.getCapa(widget.capaId);
      if (mounted) {
        setState(() {
          _task = t;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  int? get _me => AppServices.of(context).auth.currentUser?.id;
  bool get _isAdmin =>
      AppServices.of(context).auth.currentUser?.isAdmin ?? false;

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

  Future<void> _editText({required bool rootCause}) async {
    final t = _task!;
    final audit = AppServices.of(context).audit;
    final text = await showDialog<String>(
      context: context,
      builder: (_) => _EditTextDialog(
          title: rootCause ? 'Root cause' : 'Action',
          initial: rootCause ? t.rootCause : t.action),
    );
    if (text == null || !mounted) return;
    await _run(() => rootCause
        ? audit.updateCapa(t.id, rootCause: text)
        : audit.updateCapa(t.id, action: text));
  }

  Future<void> _chooseOwner() async {
    final services = AppServices.of(context);
    try {
      final admins = (await services.admin.listUsers(role: 'Admin'))
          .where((u) => u.isActive)
          .toList();
      if (!mounted) return;
      final picked = await pickUsers(context,
          title: 'Owner (administrator)',
          users: admins,
          selected: {if (_task!.ownerId != null) _task!.ownerId!},
          multiple: false);
      if (picked == null || picked.isEmpty || !mounted) return;
      await _run(
          () => services.audit.updateCapa(_task!.id, ownerId: picked.first),
          'Owner assigned.');
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  Future<void> _chooseDue() async {
    final audit = AppServices.of(context).audit;
    final now = DateTime.now();
    final d = await showDatePicker(
        context: context,
        initialDate: now.add(const Duration(days: 14)),
        firstDate: DateTime(now.year - 1),
        lastDate: DateTime(now.year + 3));
    if (d == null || !mounted) return;
    await _run(
        () => audit.updateCapa(_task!.id, dueDate: isoDay(d)), 'Due date set.');
  }

  Future<void> _progress(String? state) async {
    final audit = AppServices.of(context).audit;
    final note = await askForText(context,
        title: state == null ? 'Progress note' : 'Move to $state',
        label: 'Note',
        hint: 'What was done?',
        confirmLabel: 'Save',
        minLength: 1,
        maxLength: 2000);
    if (note == null || !mounted) return;
    await _run(() => audit.addProgress(_task!.id, note, state: state));
  }

  Future<void> _review(bool verify) async {
    final audit = AppServices.of(context).audit;
    final note = await askForText(context,
        title: verify ? 'Verify task' : 'Reopen task',
        label: verify ? 'How was the action checked?' : 'Why is it reopened?',
        confirmLabel: verify ? 'Verify' : 'Reopen',
        minLength: verify ? 1 : 5,
        maxLength: 2000);
    if (note == null || !mounted) return;
    await _run(() => audit.review(_task!.id, verify: verify, note: note),
        verify ? 'Task verified.' : 'Task reopened.');
  }

  Future<void> _attach() async {
    final audit = AppServices.of(context).audit;
    final file = await pickDocument();
    if (file == null || !mounted) return;
    await _run(
        () => audit.addCapaEvidence(_task!.id,
            fileName: file.name, bytes: file.bytes),
        '${file.name} attached.');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('CAPA task #${widget.capaId}')),
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _body()),
    );
  }

  Widget _body() {
    final t = _task;
    if (t == null) {
      return _error == null
          ? const Center(
              child: CircularProgressIndicator(color: AppColors.primary))
          : MessageView(
              icon: Icons.cloud_off,
              text: _error!,
              actionLabel: 'Try again',
              onAction: _load);
    }
    final isOwner = t.ownerId != null && t.ownerId == _me;
    final isAuditor = t.auditorId == _me;
    final canPlan = !t.isVerified && (isAuditor || _isAdmin) && !_busy;
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    final next = t.nextOwnerState;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        AuditCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                Expanded(
                    child: Text(t.auditTitle ?? '',
                        style: const TextStyle(fontWeight: FontWeight.w700))),
                capaStateBadge(t.state),
              ]),
              const SizedBox(height: 6),
              Row(children: [
                if (t.severity != null) severityBadge(t.severity!),
                const SizedBox(width: 8),
                Text('Clause ${t.clauseNo}', style: grey),
                const Spacer(),
                if (t.overdue)
                  const StatusBadge(
                      label: 'Overdue',
                      color: AppColors.primary,
                      icon: Icons.alarm)
                else if (t.dueSoon)
                  const StatusBadge(
                      label: 'Due soon', color: AppColors.pending),
              ]),
              const SizedBox(height: 8),
              Text(t.findingDescription ?? '',
                  style: const TextStyle(fontSize: 13)),
            ],
          ),
        ),
        _Field(
          label: 'Root cause',
          value: t.rootCause,
          hint: 'Suggested by ${t.suggestedBy}',
          onEdit: canPlan ? () => _editText(rootCause: true) : null,
        ),
        _Field(
          label: 'Corrective action',
          value: t.action,
          onEdit: canPlan ? () => _editText(rootCause: false) : null,
        ),
        Card(
          color: Colors.white,
          child: Column(children: [
            ListTile(
              leading: const Icon(Icons.person_outline),
              title: const Text('Owner'),
              subtitle: Text(t.ownerName ?? 'Not assigned'),
              trailing:
                  canPlan ? const Icon(Icons.edit_outlined, size: 18) : null,
              onTap: canPlan ? _chooseOwner : null,
            ),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.event),
              title: const Text('Due date'),
              subtitle: Text(t.dueDate ?? 'Not set'),
              trailing:
                  canPlan ? const Icon(Icons.edit_outlined, size: 18) : null,
              onTap: canPlan ? _chooseDue : null,
            ),
          ]),
        ),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (isOwner && next != null)
            ElevatedButton.icon(
              onPressed:
                  _busy || t.dueDate == null ? null : () => _progress(next),
              icon:
                  Icon(next == 'Completed' ? Icons.done_all : Icons.play_arrow),
              label:
                  Text(next == 'Completed' ? 'Mark completed' : 'Start work'),
            ),
          if (isOwner && !t.isVerified)
            OutlinedButton.icon(
              onPressed: _busy ? null : () => _progress(null),
              icon: const Icon(Icons.note_add_outlined),
              label: const Text('Add note'),
            ),
          if (isAuditor && t.state == 'Completed') ...[
            ElevatedButton.icon(
              onPressed: _busy ? null : () => _review(true),
              icon: const Icon(Icons.verified),
              label: const Text('Verify'),
            ),
            OutlinedButton.icon(
              onPressed: _busy ? null : () => _review(false),
              icon: const Icon(Icons.replay),
              label: const Text('Reopen'),
            ),
          ],
          if ((isOwner || isAuditor) && !t.isVerified)
            OutlinedButton.icon(
              onPressed: _busy ? null : _attach,
              icon: const Icon(Icons.attach_file),
              label: const Text('Attach evidence'),
            ),
        ]),
        const SizedBox(height: 16),
        SectionLabel('Evidence (${t.evidence.length})'),
        if (t.evidence.isEmpty) Text('No files.', style: grey),
        for (final e in t.evidence)
          Text('• ${e.name} (${(e.size / 1024).toStringAsFixed(0)} KB)',
              style: const TextStyle(fontSize: 13)),
        const SizedBox(height: 16),
        SectionLabel('History (${t.updates.length})'),
        if (t.updates.isEmpty) Text('No progress recorded yet.', style: grey),
        for (final u in t.updates)
          ListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            leading: Icon(u.stateTo == null ? Icons.notes : Icons.swap_horiz,
                color: AppColors.text),
            title: Text(u.note),
            subtitle: Text([
              if (u.stateTo != null) '${u.stateFrom} → ${u.stateTo}',
              u.authorName ?? '',
              formatDateTime(u.createdAt),
            ].join(' • ')),
          ),
      ],
    );
  }
}

class _Field extends StatelessWidget {
  const _Field(
      {required this.label, required this.value, this.hint, this.onEdit});

  final String label;
  final String value;
  final String? hint;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    return AuditCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(child: SectionLabel(label)),
            if (onEdit != null)
              IconButton(
                  visualDensity: VisualDensity.compact,
                  onPressed: onEdit,
                  icon: const Icon(Icons.edit_outlined, size: 18)),
          ]),
          Text(value, style: const TextStyle(fontSize: 13, height: 1.4)),
          if (hint != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(hint!,
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade500)),
            ),
        ],
      ),
    );
  }
}

class _EditTextDialog extends StatefulWidget {
  const _EditTextDialog({required this.title, required this.initial});

  final String title;
  final String initial;

  @override
  State<_EditTextDialog> createState() => _EditTextDialogState();
}

class _EditTextDialogState extends State<_EditTextDialog> {
  late final _controller = TextEditingController(text: widget.initial);
  final _formKey = GlobalKey<FormState>();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: Form(
        key: _formKey,
        child: TextFormField(
          controller: _controller,
          minLines: 3,
          maxLines: 8,
          maxLength: 2000,
          validator: (v) =>
              (v ?? '').trim().length < 5 ? 'At least 5 characters' : null,
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        ElevatedButton(
          onPressed: () {
            if (_formKey.currentState!.validate()) {
              Navigator.of(context).pop(_controller.text.trim());
            }
          },
          child: const Text('Save'),
        ),
      ],
    );
  }
}
