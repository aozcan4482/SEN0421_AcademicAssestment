import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/admin.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../utils/formatters.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';
import 'admin_project_screen.dart';
import 'create_project_screen.dart';

/// All projects with jury progress and open unlock requests.
class AdminProjectsTab extends StatefulWidget {
  const AdminProjectsTab({super.key});

  @override
  State<AdminProjectsTab> createState() => _AdminProjectsTabState();
}

class _AdminProjectsTabState extends State<AdminProjectsTab> {
  List<AdminProjectSummary>? _projects;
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
      final projects = await AppServices.of(context).admin.listProjects();
      if (!mounted) return;
      setState(() {
        _projects = projects;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _open(AdminProjectSummary project) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) =>
            AdminProjectScreen(projectId: project.id, title: project.name)));
    if (mounted) _load();
  }

  Future<void> _create() async {
    final created = await Navigator.of(context).push(
        MaterialPageRoute<AdminProjectDetail>(
            builder: (_) => const CreateProjectScreen()));
    if (created == null || !mounted) return;
    await _load();
    if (!mounted) return;
    await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) =>
            AdminProjectScreen(projectId: created.id, title: created.name)));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        // Unique tags: several tabs with buttons stay in the tree.
        heroTag: 'new-project',
        onPressed: _create,
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        icon: const Icon(Icons.add),
        label: const Text('New project'),
      ),
      body: RefreshIndicator(
          color: AppColors.primary, onRefresh: _load, child: _buildBody()),
    );
  }

  Widget _buildBody() {
    final projects = _projects;
    if (projects == null) {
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
    if (projects.isEmpty) {
      return const MessageView(
          icon: Icons.inbox_outlined, text: 'No projects yet.');
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
      children: [
        for (final p in projects)
          Card(
            color: Colors.white,
            margin: const EdgeInsets.only(bottom: 10),
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: () => _open(p),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(p.name,
                              style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.text)),
                        ),
                        _ProjectStateBadge(project: p),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(formatDateTime(p.examDateTime),
                        style: TextStyle(
                            fontSize: 11, color: Colors.grey.shade600)),
                    const SizedBox(height: 8),
                    Text(
                      '${p.memberCount} members • '
                      '${p.completedJuryCount}/${p.juryCount} jury submitted',
                      style:
                          const TextStyle(fontSize: 12, color: AppColors.text),
                    ),
                    if (p.pendingUnlockCount > 0) ...[
                      const SizedBox(height: 6),
                      StatusBadge(
                          label: '${p.pendingUnlockCount} unlock request(s)',
                          color: AppColors.pending,
                          icon: Icons.lock_open),
                    ],
                    const SizedBox(height: 10),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: LinearProgressIndicator(
                        value: p.progress,
                        minHeight: 4,
                        backgroundColor: Colors.grey.shade200,
                        valueColor: const AlwaysStoppedAnimation<Color>(
                            AppColors.success),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _ProjectStateBadge extends StatelessWidget {
  const _ProjectStateBadge({required this.project});

  final AdminProjectSummary project;

  @override
  Widget build(BuildContext context) {
    if (project.resultsPublished) {
      return const StatusBadge(
          label: 'Published',
          color: AppColors.success,
          icon: Icons.verified_outlined);
    }
    final color = switch (project.status) {
      'Completed' => AppColors.success,
      'In Progress' => AppColors.pending,
      _ => AppColors.locked,
    };
    return StatusBadge(label: project.status, color: color);
  }
}
