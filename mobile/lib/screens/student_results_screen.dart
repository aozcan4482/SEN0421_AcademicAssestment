import 'package:material_ui/material_ui.dart';

import '../config/app_theme.dart';
import '../models/student_result.dart';
import '../services/api_client.dart';
import '../services/app_services.dart';
import '../utils/formatters.dart';
import '../widgets/common.dart';
import '../widgets/status_badge.dart';

/// The student's projects. The final score appears once the administrator
/// publishes the results; individual jury scores are never shown.
class StudentResultsScreen extends StatefulWidget {
  const StudentResultsScreen({super.key});

  static const route = '/student';

  @override
  State<StudentResultsScreen> createState() => _StudentResultsScreenState();
}

class _StudentResultsScreenState extends State<StudentResultsScreen> {
  List<StudentProjectResult>? _results;
  String? _error;
  bool _loading = false;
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
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await AppServices.of(context).student.listResults();
      if (!mounted) return;
      setState(() => _results = results);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('My Results',
            style: TextStyle(fontWeight: FontWeight.w700)),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      drawer: const AccountDrawer(),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: _load,
        child: _buildBody(),
      ),
    );
  }

  Widget _buildBody() {
    final results = _results;
    if (results == null && _loading) {
      return const Center(
          child: CircularProgressIndicator(color: AppColors.primary));
    }
    if (results == null) {
      return MessageView(
          icon: Icons.cloud_off,
          text: _error ?? 'Could not load your results.',
          actionLabel: 'Try again',
          onAction: _load);
    }
    if (results.isEmpty) {
      return const MessageView(
          icon: Icons.inbox_outlined,
          text: 'You are not a member of any project yet.');
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const SectionLabel('My projects'),
        for (final r in results) StudentResultCard(result: r),
      ],
    );
  }
}

/// One project of the student with its publication state.
class StudentResultCard extends StatelessWidget {
  const StudentResultCard({super.key, required this.result});

  final StudentProjectResult result;

  @override
  Widget build(BuildContext context) {
    final published = result.published && result.finalScore != null;
    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(result.projectName,
                      style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: AppColors.text)),
                  const SizedBox(height: 4),
                  Text(formatDateTime(result.examDateTime),
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade600)),
                  const SizedBox(height: 8),
                  published
                      ? const StatusBadge(
                          label: 'Published',
                          color: AppColors.success,
                          icon: Icons.verified_outlined)
                      : const StatusBadge(
                          label: 'Awaiting results',
                          color: AppColors.locked,
                          icon: Icons.hourglass_empty),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Column(
              children: [
                Text(
                  published ? formatScore(result.finalScore!) : '–',
                  style: TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w800,
                      color: published ? AppColors.primary : AppColors.locked),
                ),
                const Text('out of 100',
                    style: TextStyle(fontSize: 11, color: AppColors.text)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
