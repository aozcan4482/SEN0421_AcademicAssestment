import 'package:material_ui/material_ui.dart';

import '../../models/admin.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/formatters.dart';
import '../../widgets/common.dart';
import '../../widgets/user_picker.dart';

/// Creates a project. Members and jury members are assigned afterwards on
/// the project screen. Returns the created project.
class CreateProjectScreen extends StatefulWidget {
  const CreateProjectScreen({super.key});

  @override
  State<CreateProjectScreen> createState() => _CreateProjectScreenState();
}

class _CreateProjectScreenState extends State<CreateProjectScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _description = TextEditingController();
  ManagedUser? _advisor;
  DateTime? _exam;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _chooseAdvisor() async {
    final services = AppServices.of(context);
    try {
      final juries = (await services.admin.listUsers(role: 'Jury'))
          .where((u) => u.isActive)
          .toList();
      if (!mounted) return;
      final picked = await pickUsers(context,
          title: 'Advisor',
          users: juries,
          selected: {if (_advisor != null) _advisor!.id},
          multiple: false);
      if (picked == null || picked.isEmpty || !mounted) return;
      setState(() => _advisor = juries.firstWhere((u) => u.id == picked.first));
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  Future<void> _chooseExam() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: _exam ?? now,
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 2),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_exam ?? DateTime(2000, 1, 1, 10)),
    );
    if (time == null || !mounted) return;
    setState(() => _exam =
        DateTime(date.year, date.month, date.day, time.hour, time.minute));
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final project = await AppServices.of(context).admin.createProject(
            name: _name.text,
            description: _description.text,
            advisorId: _advisor?.id,
            examDateTime: _exam,
          );
      if (mounted) Navigator.of(context).pop(project);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('New project')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _name,
              maxLength: 200,
              decoration: const InputDecoration(labelText: 'Project name'),
              validator: (v) =>
                  (v ?? '').trim().length < 3 ? 'At least 3 characters' : null,
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _description,
              minLines: 2,
              maxLines: 5,
              maxLength: 2000,
              decoration:
                  const InputDecoration(labelText: 'Description (optional)'),
            ),
            const SizedBox(height: 8),
            Card(
              color: Colors.white,
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.school_outlined),
                    title: const Text('Advisor'),
                    subtitle: Text(_advisor?.name ?? 'Not set'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _chooseAdvisor,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.schedule),
                    title: const Text('Exam date and time'),
                    subtitle: Text(formatDateTime(_exam)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _chooseExam,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: _busy ? null : _save,
              child: _busy
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white))
                  : const Text('Create project'),
            ),
            const SizedBox(height: 8),
            Text(
              'Team members and jury members are assigned on the project screen.',
              style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
            ),
          ],
        ),
      ),
    );
  }
}
