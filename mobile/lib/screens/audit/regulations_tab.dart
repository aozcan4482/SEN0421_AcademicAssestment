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
import 'regulation_screen.dart';

/// Uploaded regulations; new ones are uploaded from here (PDF or text).
class RegulationsTab extends StatefulWidget {
  const RegulationsTab({super.key});

  @override
  State<RegulationsTab> createState() => _RegulationsTabState();
}

class _RegulationsTabState extends State<RegulationsTab> {
  List<RegulationSummary>? _items;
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
      final items = await AppServices.of(context).audit.listRegulations();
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

  Future<void> _open(int id, String title) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => RegulationScreen(regulationId: id, title: title)));
    if (mounted) _load();
  }

  Future<void> _upload() async {
    final created = await showDialog<RegulationSummary>(
        context: context, builder: (_) => const _UploadDialog());
    if (created == null || !mounted) return;
    showMessage(context, '${created.clauseCount} clauses found.');
    await _load();
    if (mounted) await _open(created.id, created.title);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'upload-regulation',
        onPressed: _upload,
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        icon: const Icon(Icons.upload_file),
        label: const Text('Upload'),
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: _load,
        child: _body(),
      ),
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
      return const MessageView(
          icon: Icons.description_outlined,
          text:
              'No regulations yet. Upload a regulation (PDF or text) to start.');
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
      children: [
        for (final r in items)
          AuditCard(
            onTap: () => _open(r.id, r.title),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(r.title,
                          style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              color: AppColors.text)),
                      const SizedBox(height: 4),
                      Text(
                        'Version ${r.version} • ${r.clauseCount} clauses • '
                        '${r.questionSetCount} question set(s)',
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey.shade600),
                      ),
                      Text(formatDateTime(r.uploadedAt),
                          style: TextStyle(
                              fontSize: 11, color: Colors.grey.shade500)),
                    ],
                  ),
                ),
                if (r.hasApprovedSet)
                  const StatusBadge(
                      label: 'Approved set',
                      color: AppColors.success,
                      icon: Icons.verified_outlined),
              ],
            ),
          ),
      ],
    );
  }
}

class _UploadDialog extends StatefulWidget {
  const _UploadDialog();

  @override
  State<_UploadDialog> createState() => _UploadDialogState();
}

class _UploadDialogState extends State<_UploadDialog> {
  final _formKey = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _version = TextEditingController(text: '1.0');
  PickedDocument? _file;
  DateTime? _effective;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    _version.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final file = await pickDocument();
    if (file != null && mounted) setState(() => _file = file);
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final d = await showDatePicker(
        context: context,
        initialDate: _effective ?? now,
        firstDate: DateTime(now.year - 20),
        lastDate: DateTime(now.year + 5));
    if (d != null && mounted) setState(() => _effective = d);
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    if (_file == null) {
      setState(() => _error = 'Choose a PDF or text file.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final created = await AppServices.of(context).audit.uploadRegulation(
            title: _title.text,
            version: _version.text,
            fileName: _file!.name,
            bytes: _file!.bytes,
            effectiveDate: _effective == null ? null : isoDay(_effective!),
          );
      if (mounted) Navigator.of(context).pop(created);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Upload regulation'),
      content: SingleChildScrollView(
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextFormField(
                controller: _title,
                decoration: const InputDecoration(labelText: 'Title'),
                validator: (v) => (v ?? '').trim().length < 3
                    ? 'At least 3 characters'
                    : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _version,
                decoration: const InputDecoration(labelText: 'Version'),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Required' : null,
              ),
              const SizedBox(height: 6),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.event),
                title: const Text('Effective date (optional)'),
                subtitle:
                    Text(_effective == null ? 'Not set' : isoDay(_effective!)),
                onTap: _pickDate,
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.attach_file),
                title: Text(_file?.name ?? 'Choose file (PDF or TXT)'),
                subtitle: _file == null
                    ? null
                    : Text(
                        '${(_file!.bytes.length / 1024).toStringAsFixed(0)} KB'),
                onTap: _busy ? null : _pick,
              ),
              if (_error != null)
                Text(_error!,
                    style: const TextStyle(
                        fontSize: 12, color: AppColors.primary)),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        ElevatedButton(
            onPressed: _busy ? null : _save,
            child: Text(_busy ? 'Uploading…' : 'Upload')),
      ],
    );
  }
}
