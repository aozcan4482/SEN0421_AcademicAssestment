import 'package:material_ui/material_ui.dart';

import '../config/app_theme.dart';
import '../models/admin.dart';

/// Lets the administrator choose users from a list, with a search box.
///
/// With [multiple] the dialog returns the ids of all checked users when
/// "Save" is pressed; otherwise it returns the single tapped user.
/// Returns null when cancelled.
Future<List<int>?> pickUsers(
  BuildContext context, {
  required String title,
  required List<ManagedUser> users,
  Set<int> selected = const {},
  bool multiple = true,
}) {
  return showDialog<List<int>>(
    context: context,
    builder: (_) => _UserPickerDialog(
        title: title, users: users, selected: selected, multiple: multiple),
  );
}

class _UserPickerDialog extends StatefulWidget {
  const _UserPickerDialog({
    required this.title,
    required this.users,
    required this.selected,
    required this.multiple,
  });

  final String title;
  final List<ManagedUser> users;
  final Set<int> selected;
  final bool multiple;

  @override
  State<_UserPickerDialog> createState() => _UserPickerDialogState();
}

class _UserPickerDialogState extends State<_UserPickerDialog> {
  late final Set<int> _selected = {...widget.selected};
  String _query = '';

  List<ManagedUser> get _visible {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return widget.users;
    return widget.users
        .where((u) =>
            u.name.toLowerCase().contains(q) ||
            u.username.toLowerCase().contains(q))
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visible;
    return AlertDialog(
      title: Text(widget.title),
      contentPadding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      content: SizedBox(
        width: double.maxFinite,
        height: 420,
        child: Column(
          children: [
            TextField(
              decoration: const InputDecoration(
                  prefixIcon: Icon(Icons.search), hintText: 'Search'),
              onChanged: (v) => setState(() => _query = v),
            ),
            const SizedBox(height: 8),
            if (widget.multiple)
              Align(
                alignment: Alignment.centerLeft,
                child: Text('${_selected.length} selected',
                    style:
                        TextStyle(fontSize: 12, color: Colors.grey.shade600)),
              ),
            Expanded(
              child: visible.isEmpty
                  ? const Center(child: Text('No matching users'))
                  : ListView.builder(
                      itemCount: visible.length,
                      itemBuilder: (context, i) {
                        final u = visible[i];
                        if (!widget.multiple) {
                          return ListTile(
                            title: Text(u.name),
                            subtitle: Text(u.username),
                            trailing: widget.selected.contains(u.id)
                                ? const Icon(Icons.check,
                                    color: AppColors.primary)
                                : null,
                            onTap: () => Navigator.of(context).pop([u.id]),
                          );
                        }
                        return CheckboxListTile(
                          value: _selected.contains(u.id),
                          title: Text(u.name),
                          subtitle: Text(u.username),
                          onChanged: (checked) => setState(() {
                            if (checked ?? false) {
                              _selected.add(u.id);
                            } else {
                              _selected.remove(u.id);
                            }
                          }),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        if (widget.multiple)
          ElevatedButton(
              onPressed: () => Navigator.of(context).pop(_selected.toList()),
              child: const Text('Save')),
      ],
    );
  }
}
