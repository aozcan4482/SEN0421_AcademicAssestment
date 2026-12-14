import 'package:material_ui/material_ui.dart';

import '../../widgets/common.dart';
import 'audit_module_view.dart';

/// Auditor home: regulations and question sets, audits, CAPA tasks.
class AuditorHomeScreen extends StatelessWidget {
  const AuditorHomeScreen({super.key});

  static const route = '/auditor';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title:
            const Text('Audit', style: TextStyle(fontWeight: FontWeight.w700)),
      ),
      drawer: const AccountDrawer(),
      body: const AuditModuleView(),
    );
  }
}
