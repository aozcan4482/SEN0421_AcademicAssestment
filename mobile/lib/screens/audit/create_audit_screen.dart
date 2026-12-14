import 'package:material_ui/material_ui.dart';

import '../../models/admin.dart';
import '../../models/audit.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../widgets/audit_badges.dart';
import '../../widgets/common.dart';
import '../../widgets/user_picker.dart';

/// Plans an audit: approved question set, auditor and audit period
/// (projects examined in the period are in scope). Returns the audit.
class CreateAuditScreen extends StatefulWidget {
  const CreateAuditScreen({super.key});

  @override
  State<CreateAuditScreen> createState() => _CreateAuditScreenState();
}

class _CreateAuditScreenState extends State<CreateAuditScreen> {
  final _formKey = GlobalKey<FormState>();
  final _title = TextEditingController();
  List<QuestionSetSummary> _sets = const [];
  QuestionSetSummary? _set;
  ManagedUser? _auditor;
  DateTimeRange? _period;
  DateTime? _planned;
  bool _busy = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      _loadSets();
    }
  }

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _loadSets() async {
    try {
      final sets = await AppServices.of(context)
          .audit
          .listQuestionSets(status: 'Approved');
      if (mounted) setState(() => _sets = sets);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  Future<void> _chooseSet() async {
    final picked = await showDialog<QuestionSetSummary>(
      context: context,
      builder: (context) => SimpleDialog(
        title: const Text('Approved question set'),
        children: [
          if (_sets.isEmpty)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                  'No approved question set yet. Approve one under Regulations.'),
            ),
          for (final s in _sets)
            SimpleDialogOption(
              onPressed: () => Navigator.of(context).pop(s),
              child: Text('${s.label} • ${s.questionCount} questions'),
            ),
        ],
      ),
    );
    if (picked != null && mounted) setState(() => _set = picked);
  }

  Future<void> _chooseAuditor() async {
    final admin = AppServices.of(context).admin;
    try {
      final auditors = (await admin.listUsers(role: 'Auditor'))
          .where((u) => u.isActive)
          .toList();
      if (!mounted) return;
      final picked = await pickUsers(context,
          title: 'Auditor',
          users: auditors,
          selected: {if (_auditor != null) _auditor!.id},
          multiple: false);
      if (picked == null || picked.isEmpty || !mounted) return;
      setState(
          () => _auditor = auditors.firstWhere((u) => u.id == picked.first));
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  Future<void> _choosePeriod() async {
    final now = DateTime.now();
    final range = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 2),
      initialDateRange: _period,
    );
    if (range != null && mounted) setState(() => _period = range);
  }

  Future<void> _choosePlanned() async {
    final now = DateTime.now();
    final d = await showDatePicker(
        context: context,
        initialDate: _planned ?? now,
        firstDate: DateTime(now.year - 1),
        lastDate: DateTime(now.year + 2));
    if (d != null && mounted) setState(() => _planned = d);
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    if (_set == null || _auditor == null || _period == null) {
      showMessage(
          context, 'Choose a question set, an auditor and the audit period.');
      return;
    }
    setState(() => _busy = true);
    try {
      final audit = await AppServices.of(context).audit.createAudit(
            title: _title.text,
            questionSetId: _set!.id,
            auditorId: _auditor!.id,
            periodStart: isoDay(_period!.start),
            periodEnd: isoDay(_period!.end),
            plannedDate: _planned == null ? null : isoDay(_planned!),
          );
      if (mounted) Navigator.of(context).pop(audit);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Plan audit')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _title,
              maxLength: 200,
              decoration: const InputDecoration(labelText: 'Audit title'),
              validator: (v) =>
                  (v ?? '').trim().length < 3 ? 'At least 3 characters' : null,
            ),
            Card(
              color: Colors.white,
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.checklist),
                    title: const Text('Question set'),
                    subtitle: Text(_set?.label ?? 'Not chosen'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _chooseSet,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.person_search),
                    title: const Text('Auditor'),
                    subtitle: Text(_auditor?.name ?? 'Not chosen'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _chooseAuditor,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.date_range),
                    title: const Text('Audit period'),
                    subtitle: Text(_period == null
                        ? 'Projects examined in this period are audited'
                        : '${isoDay(_period!.start)} – ${isoDay(_period!.end)}'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _choosePeriod,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.event),
                    title: const Text('Planned date (optional)'),
                    subtitle:
                        Text(_planned == null ? 'Not set' : isoDay(_planned!)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _choosePlanned,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: _busy ? null : _save,
              child: Text(_busy ? 'Saving…' : 'Plan audit'),
            ),
          ],
        ),
      ),
    );
  }
}
