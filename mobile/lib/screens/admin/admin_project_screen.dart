import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/admin.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/formatters.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';
import '../../widgets/user_picker.dart';

/// One project for the administrator: team, jury and results.
class AdminProjectScreen extends StatefulWidget {
  const AdminProjectScreen(
      {super.key, required this.projectId, required this.title});

  final int projectId;
  final String title;

  @override
  State<AdminProjectScreen> createState() => _AdminProjectScreenState();
}

class _AdminProjectScreenState extends State<AdminProjectScreen> {
  AdminProjectDetail? _project;
  ProjectResults? _results;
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
    final admin = AppServices.of(context).admin;
    try {
      final project = await admin.getProject(widget.projectId);
      final results = await admin.getResults(widget.projectId);
      if (!mounted) return;
      setState(() {
        _project = project;
        _results = results;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  /// Runs an action, shows the server's message on failure and reloads.
  Future<void> _run(Future<void> Function() action, {String? success}) async {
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

  Future<void> _editPeople({required bool jury}) async {
    final project = _project!;
    final admin = AppServices.of(context).admin;
    List<ManagedUser> candidates;
    try {
      candidates = (await admin.listUsers(role: jury ? 'Jury' : 'Student'))
          .where((u) => u.isActive)
          .toList();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
      return;
    }
    if (!mounted) return;
    final current = (jury ? project.juries : project.members).map((p) => p.id);
    final picked = await pickUsers(context,
        title: jury ? 'Jury members' : 'Team members',
        users: candidates,
        selected: current.toSet());
    if (picked == null) return;
    await _run(
      () => jury
          ? admin.setJuries(project.id, picked)
          : admin.setMembers(project.id, picked),
      success: jury ? 'Jury updated.' : 'Team updated.',
    );
  }

  Future<void> _calculate() async {
    final admin = AppServices.of(context).admin;
    await _run(() => admin.calculateResults(widget.projectId),
        success: 'Final scores calculated.');
  }

  Future<void> _publish() async {
    final admin = AppServices.of(context).admin;
    final ok = await confirmAction(
      context,
      title: 'Publish results?',
      message:
          'Students will see their final scores. Published results are final: '
          'scores can no longer be reopened or recalculated.',
      confirmLabel: 'Publish',
    );
    if (!ok || !mounted) return;
    await _run(() => admin.publishResults(widget.projectId),
        success: 'Results published.');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar:
          AppBar(title: Text(widget.title, overflow: TextOverflow.ellipsis)),
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _buildBody()),
    );
  }

  Widget _buildBody() {
    final project = _project;
    final results = _results;
    if (project == null || results == null) {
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
    final locked = project.resultsPublished;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _Header(project: project),
        const SizedBox(height: 16),
        _PeopleCard(
          title: 'Team members',
          emptyText: 'No members assigned.',
          people: project.members,
          onEdit: locked || _busy ? null : () => _editPeople(jury: false),
        ),
        const SizedBox(height: 12),
        _PeopleCard(
          title: 'Jury',
          emptyText: 'No jury members assigned.',
          people: project.juries,
          showCompletion: true,
          onEdit: locked || _busy ? null : () => _editPeople(jury: true),
        ),
        const SizedBox(height: 12),
        _ResultsCard(
          results: results,
          canCalculate: !locked && project.allJuriesCompleted && !_busy,
          canPublish: !locked && results.complete && !_busy,
          onCalculate: _calculate,
          onPublish: _publish,
        ),
      ],
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.project});

  final AdminProjectDetail project;

  @override
  Widget build(BuildContext context) {
    final grey = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    return Card(
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(project.name,
                      style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.text)),
                ),
                StatusBadge(
                  label:
                      project.resultsPublished ? 'Published' : project.status,
                  color: project.resultsPublished
                      ? AppColors.success
                      : AppColors.pending,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(formatDateTime(project.examDateTime), style: grey),
            if (project.advisorName != null)
              Text('Advisor: ${project.advisorName}', style: grey),
            if (project.description != null &&
                project.description!.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(project.description!,
                  style: TextStyle(
                      fontSize: 13, color: Colors.grey.shade700, height: 1.4)),
            ],
          ],
        ),
      ),
    );
  }
}

class _PeopleCard extends StatelessWidget {
  const _PeopleCard({
    required this.title,
    required this.emptyText,
    required this.people,
    required this.onEdit,
    this.showCompletion = false,
  });

  final String title;
  final String emptyText;
  final List<ProjectPerson> people;
  final VoidCallback? onEdit;
  final bool showCompletion;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 8, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: SectionLabel('$title (${people.length})')),
                TextButton.icon(
                  onPressed: onEdit,
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('Edit'),
                ),
              ],
            ),
            if (people.isEmpty)
              Text(emptyText,
                  style: TextStyle(fontSize: 13, color: Colors.grey.shade600)),
            for (final p in people)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    const Icon(Icons.person_outline,
                        size: 16, color: AppColors.text),
                    const SizedBox(width: 6),
                    Expanded(
                        child:
                            Text(p.name, style: const TextStyle(fontSize: 13))),
                    if (showCompletion)
                      p.isCompleted
                          ? const StatusBadge(
                              label: 'Submitted',
                              color: AppColors.success,
                              icon: Icons.lock_outline)
                          : const StatusBadge(
                              label: 'In progress', color: AppColors.pending),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ResultsCard extends StatelessWidget {
  const _ResultsCard({
    required this.results,
    required this.canCalculate,
    required this.canPublish,
    required this.onCalculate,
    required this.onPublish,
  });

  final ProjectResults results;
  final bool canCalculate;
  final bool canPublish;
  final VoidCallback onCalculate;
  final VoidCallback onPublish;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SectionLabel('Final results'),
            if (results.results.isEmpty)
              Text('No team members.',
                  style: TextStyle(fontSize: 13, color: Colors.grey.shade600)),
            for (final r in results.results)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Expanded(
                        child:
                            Text(r.name, style: const TextStyle(fontSize: 13))),
                    Text(
                      r.finalScore == null ? '–' : formatScore(r.finalScore!),
                      style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: AppColors.text),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: 12),
            if (results.published)
              const StatusBadge(
                  label: 'Published to students – final',
                  color: AppColors.success,
                  icon: Icons.verified_outlined)
            else ...[
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: canCalculate ? onCalculate : null,
                      icon: const Icon(Icons.calculate_outlined),
                      label: const Text('Calculate'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: canPublish ? onPublish : null,
                      icon: const Icon(Icons.publish),
                      label: const Text('Publish'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                'Scores can be calculated once every jury member has submitted, '
                'and published once every member has a final score.',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
