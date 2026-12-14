import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import 'audits_tab.dart';
import 'capa_tab.dart';
import 'regulations_tab.dart';

/// The audit module in three tabs: audits, regulations and CAPA tasks.
/// Used as the auditor's home and as the administrator's "Audit" section.
class AuditModuleView extends StatelessWidget {
  const AuditModuleView({super.key});

  @override
  Widget build(BuildContext context) {
    return const DefaultTabController(
      length: 3,
      child: Column(
        children: [
          Material(
            color: Colors.white,
            child: TabBar(
              labelColor: AppColors.primary,
              indicatorColor: AppColors.primary,
              unselectedLabelColor: AppColors.text,
              tabs: [
                Tab(text: 'Audits'),
                Tab(text: 'Regulations'),
                Tab(text: 'CAPA'),
              ],
            ),
          ),
          Expanded(
            child: TabBarView(
              children: [AuditsTab(), RegulationsTab(), CapaTab()],
            ),
          ),
        ],
      ),
    );
  }
}
