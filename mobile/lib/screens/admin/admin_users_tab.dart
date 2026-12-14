import 'package:material_ui/material_ui.dart';

import '../../config/app_theme.dart';
import '../../models/admin.dart';
import '../../services/api_client.dart';
import '../../services/app_services.dart';
import '../../widgets/common.dart';
import '../../widgets/status_badge.dart';

/// Registered accounts: filter by role, register new CATS users and
/// deactivate or reactivate accounts.
class AdminUsersTab extends StatefulWidget {
  const AdminUsersTab({super.key});

  @override
  State<AdminUsersTab> createState() => _AdminUsersTabState();
}

class _AdminUsersTabState extends State<AdminUsersTab> {
  String? _role;
  List<ManagedUser>? _users;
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
      final users = await AppServices.of(context).admin.listUsers(role: _role);
      if (!mounted) return;
      setState(() {
        _users = users;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _create() async {
    final created = await showDialog<ManagedUser>(
        context: context, builder: (_) => const _CreateUserDialog());
    if (created == null || !mounted) return;
    showMessage(context, '${created.name} registered.');
    _load();
  }

  Future<void> _toggleActive(ManagedUser user) async {
    final admin = AppServices.of(context).admin;
    if (user.isActive) {
      final ok = await confirmAction(context,
          title: 'Deactivate account?',
          message: '${user.name} will no longer be able to sign in. '
              'The account and its history are kept.',
          confirmLabel: 'Deactivate');
      if (!ok || !mounted) return;
    }
    try {
      await admin.setActive(user.id, !user.isActive);
      if (mounted) _load();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        // Unique tags: several tabs with buttons stay in the tree.
        heroTag: 'register-user',
        onPressed: _create,
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        icon: const Icon(Icons.person_add_alt),
        label: const Text('Register user'),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: Row(
              children: [
                for (final role in [null, ...assignableRoles])
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(role ?? 'All'),
                      selected: _role == role,
                      onSelected: (_) {
                        setState(() {
                          _role = role;
                          _users = null;
                        });
                        _load();
                      },
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
                color: AppColors.primary,
                onRefresh: _load,
                child: _buildList()),
          ),
        ],
      ),
    );
  }

  Widget _buildList() {
    final users = _users;
    if (users == null) {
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
    if (users.isEmpty) {
      return const MessageView(
          icon: Icons.people_outline, text: 'No users found.');
    }
    final me = AppServices.of(context).auth.currentUser?.id;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 88),
      children: [
        for (final u in users)
          Card(
            color: Colors.white,
            margin: const EdgeInsets.only(bottom: 8),
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            child: ListTile(
              title: Text(u.name,
                  style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: u.isActive ? AppColors.text : AppColors.locked)),
              subtitle: Row(
                children: [
                  Flexible(
                      child: Text(u.username, overflow: TextOverflow.ellipsis)),
                  const SizedBox(width: 8),
                  StatusBadge(label: u.role, color: AppColors.primary),
                ],
              ),
              trailing: Switch(
                value: u.isActive,
                // Administrators cannot deactivate their own account.
                onChanged: u.id == me ? null : (_) => _toggleActive(u),
              ),
            ),
          ),
      ],
    );
  }
}

class _CreateUserDialog extends StatefulWidget {
  const _CreateUserDialog();

  @override
  State<_CreateUserDialog> createState() => _CreateUserDialogState();
}

class _CreateUserDialogState extends State<_CreateUserDialog> {
  final _formKey = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _name = TextEditingController();
  final _email = TextEditingController();
  String _role = 'Jury';
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _username.dispose();
    _name.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final user = await AppServices.of(context).admin.createUser(
          username: _username.text,
          name: _name.text,
          email: _email.text,
          role: _role);
      if (mounted) Navigator.of(context).pop(user);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Register user'),
      content: SingleChildScrollView(
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextFormField(
                controller: _username,
                decoration: const InputDecoration(labelText: 'CATS username'),
                validator: (v) =>
                    (v ?? '').trim().isEmpty ? 'Enter the username' : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _name,
                decoration: const InputDecoration(labelText: 'Full name'),
                validator: (v) =>
                    (v ?? '').trim().length < 2 ? 'Enter the name' : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration:
                    const InputDecoration(labelText: 'E-mail (optional)'),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: [
                  for (final role in assignableRoles.where((r) => r != 'Admin'))
                    ChoiceChip(
                      label: Text(role),
                      selected: _role == role,
                      onSelected: (_) => setState(() => _role = role),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                'No password is entered: the user signs in with CATS.',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(_error!,
                    style: const TextStyle(
                        fontSize: 12, color: AppColors.primary)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        ElevatedButton(
            onPressed: _busy ? null : _save, child: const Text('Register')),
      ],
    );
  }
}
