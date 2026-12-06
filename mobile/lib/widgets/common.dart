import 'package:material_ui/material_ui.dart';

import '../config/app_theme.dart';
import '../screens/login_screen.dart';
import '../services/app_services.dart';

/// Upper-case caption above a list, e.g. "PROJECT MEMBERS".
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(
        text.toUpperCase(),
        style: const TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: AppColors.text,
            letterSpacing: 0.8),
      ),
    );
  }
}

/// Centred icon and message for empty and error states. Built on a
/// ListView so pull-to-refresh keeps working.
class MessageView extends StatelessWidget {
  const MessageView(
      {super.key,
      required this.icon,
      required this.text,
      this.actionLabel,
      this.onAction});

  final IconData icon;
  final String text;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(32),
      children: [
        const SizedBox(height: 80),
        Icon(icon, size: 56, color: Colors.grey.shade400),
        const SizedBox(height: 12),
        Text(text,
            textAlign: TextAlign.center,
            style: const TextStyle(color: AppColors.text)),
        if (actionLabel != null) ...[
          const SizedBox(height: 16),
          Center(
              child: OutlinedButton(
                  onPressed: onAction, child: Text(actionLabel!))),
        ],
      ],
    );
  }
}

/// Side menu with the signed-in user and the sign-out action.
class AccountDrawer extends StatelessWidget {
  const AccountDrawer({super.key});

  Future<void> _logout(BuildContext context) async {
    final navigator = Navigator.of(context);
    await AppServices.of(context).auth.logout();
    navigator.pushNamedAndRemoveUntil(LoginScreen.route, (_) => false);
  }

  @override
  Widget build(BuildContext context) {
    final user = AppServices.of(context).auth.currentUser;
    return Drawer(
      child: SafeArea(
        child: Column(
          children: [
            ListTile(
              leading: CircleAvatar(
                backgroundColor: AppColors.primary,
                child: Text(
                  user?.initials ?? '?',
                  style: const TextStyle(
                      color: Colors.white, fontWeight: FontWeight.bold),
                ),
              ),
              title: Text(user?.name ?? ''),
              subtitle: Text('${user?.role ?? ''} • ${user?.username ?? ''}'),
            ),
            const Divider(),
            const Spacer(),
            ListTile(
              leading: const Icon(Icons.logout, color: AppColors.primary),
              title: const Text('Sign out'),
              onTap: () => _logout(context),
            ),
          ],
        ),
      ),
    );
  }
}

/// Shows a short message at the bottom of the screen.
void showMessage(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

/// Asks a yes/no question. Returns true when the user confirms.
Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  required String message,
  required String confirmLabel,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel')),
        ElevatedButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(confirmLabel)),
      ],
    ),
  );
  return result ?? false;
}

/// Asks for a text such as a reason or a note. Returns null on cancel.
/// [minLength] 0 makes the text optional.
Future<String?> askForText(
  BuildContext context, {
  required String title,
  required String label,
  required String confirmLabel,
  String? hint,
  int minLength = 0,
  int maxLength = 1000,
}) {
  return showDialog<String>(
    context: context,
    builder: (_) => _TextDialog(
      title: title,
      label: label,
      hint: hint,
      confirmLabel: confirmLabel,
      minLength: minLength,
      maxLength: maxLength,
    ),
  );
}

class _TextDialog extends StatefulWidget {
  const _TextDialog({
    required this.title,
    required this.label,
    required this.confirmLabel,
    required this.minLength,
    required this.maxLength,
    this.hint,
  });

  final String title;
  final String label;
  final String confirmLabel;
  final String? hint;
  final int minLength;
  final int maxLength;

  @override
  State<_TextDialog> createState() => _TextDialogState();
}

class _TextDialogState extends State<_TextDialog> {
  final _formKey = GlobalKey<FormState>();
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  String? _validate(String? value) {
    final length = (value ?? '').trim().length;
    if (length < widget.minLength) {
      return 'At least ${widget.minLength} characters';
    }
    return null;
  }

  void _submit() {
    if (_formKey.currentState!.validate()) {
      Navigator.of(context).pop(_controller.text.trim());
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: Form(
        key: _formKey,
        child: TextFormField(
          controller: _controller,
          autofocus: true,
          minLines: 3,
          maxLines: 6,
          maxLength: widget.maxLength,
          decoration:
              InputDecoration(labelText: widget.label, hintText: widget.hint),
          validator: _validate,
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        ElevatedButton(onPressed: _submit, child: Text(widget.confirmLabel)),
      ],
    );
  }
}
