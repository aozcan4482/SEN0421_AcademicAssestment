import 'package:material_ui/material_ui.dart';

import '../../widgets/common.dart';
import '../audit/audit_module_view.dart';
import 'admin_projects_tab.dart';
import 'admin_unlock_tab.dart';
import 'admin_users_tab.dart';

/// Administrator home: projects, unlock requests and user accounts.
class AdminHomeScreen extends StatefulWidget {
  const AdminHomeScreen({super.key});

  static const route = '/admin';

  @override
  State<AdminHomeScreen> createState() => _AdminHomeScreenState();
}

class _AdminHomeScreenState extends State<AdminHomeScreen> {
  int _tab = 0;

  static const _titles = ['Projects', 'Unlock Requests', 'Users', 'Audit'];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_titles[_tab],
            style: const TextStyle(fontWeight: FontWeight.w700)),
      ),
      drawer: const AccountDrawer(),
      body: IndexedStack(
        index: _tab,
        children: const [
          AdminProjectsTab(),
          AdminUnlockTab(),
          AdminUsersTab(),
          AuditModuleView(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(
              icon: Icon(Icons.folder_outlined),
              selectedIcon: Icon(Icons.folder),
              label: 'Projects'),
          NavigationDestination(
              icon: Icon(Icons.lock_open_outlined),
              selectedIcon: Icon(Icons.lock_open),
              label: 'Unlock'),
          NavigationDestination(
              icon: Icon(Icons.people_outline),
              selectedIcon: Icon(Icons.people),
              label: 'Users'),
          NavigationDestination(
              icon: Icon(Icons.fact_check_outlined),
              selectedIcon: Icon(Icons.fact_check),
              label: 'Audit'),
        ],
      ),
    );
  }
}
