import 'package:material_ui/material_ui.dart';

import '../config/app_theme.dart';
import 'status_badge.dart';

const _blue = Color(0xFF2D6CDF);

/// Badge for an audit answer: compliant, nonconforming, not applicable.
StatusBadge resultBadge(String? result) => switch (result) {
      'compliant' => const StatusBadge(
          label: 'Compliant', color: AppColors.success, icon: Icons.check),
      'nonconforming' => const StatusBadge(
          label: 'Nonconforming',
          color: AppColors.primary,
          icon: Icons.error_outline),
      'not_applicable' =>
        const StatusBadge(label: 'N/A', color: AppColors.locked),
      _ => const StatusBadge(label: 'Open', color: AppColors.pending),
    };

/// Badge for an audit or question set status.
StatusBadge auditStatusBadge(String status) => switch (status) {
      'Planned' => const StatusBadge(label: 'Planned', color: AppColors.locked),
      'In Progress' =>
        const StatusBadge(label: 'In Progress', color: AppColors.pending),
      'Completed' =>
        const StatusBadge(label: 'Completed', color: _blue, icon: Icons.flag),
      'Closed' => const StatusBadge(
          label: 'Closed', color: AppColors.success, icon: Icons.lock_outline),
      'Approved' => const StatusBadge(
          label: 'Approved',
          color: AppColors.success,
          icon: Icons.verified_outlined),
      'Draft' => const StatusBadge(
          label: 'Draft', color: AppColors.pending, icon: Icons.edit_outlined),
      _ => StatusBadge(label: status, color: AppColors.locked),
    };

/// Badge for a CAPA task state.
StatusBadge capaStateBadge(String state) => switch (state) {
      'Open' => const StatusBadge(label: 'Open', color: AppColors.locked),
      'In Progress' =>
        const StatusBadge(label: 'In Progress', color: AppColors.pending),
      'Completed' => const StatusBadge(label: 'Completed', color: _blue),
      'Verified' => const StatusBadge(
          label: 'Verified', color: AppColors.success, icon: Icons.verified),
      'Reopened' => const StatusBadge(
          label: 'Reopened', color: AppColors.primary, icon: Icons.replay),
      _ => StatusBadge(label: state, color: AppColors.locked),
    };

/// Badge for a finding severity.
StatusBadge severityBadge(String severity) => switch (severity) {
      'major' => const StatusBadge(label: 'Major', color: AppColors.primary),
      'minor' => const StatusBadge(label: 'Minor', color: AppColors.pending),
      _ => const StatusBadge(label: 'Observation', color: _blue),
    };

/// Plain white rounded card used by the audit screens.
class AuditCard extends StatelessWidget {
  const AuditCard({super.key, required this.child, this.onTap});

  final Widget child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(padding: const EdgeInsets.all(14), child: child),
      ),
    );
  }
}

/// "2026-12-15" for date pickers and the API.
String isoDay(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
