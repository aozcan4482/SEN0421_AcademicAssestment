import 'dart:io';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';

/// A file chosen by the user, read into memory.
class PickedDocument {
  const PickedDocument(this.name, this.bytes);

  final String name;
  final Uint8List bytes;
}

/// Lets the user choose a PDF or text file (regulations, evidence).
/// Returns null when cancelled.
Future<PickedDocument?> pickDocument() async {
  final result = await FilePicker.platform.pickFiles(
    type: FileType.custom,
    allowedExtensions: const ['pdf', 'txt'],
    withData: true,
  );
  final file = result?.files.single;
  if (file == null) return null;
  final bytes = file.bytes ??
      (file.path == null ? null : await File(file.path!).readAsBytes());
  if (bytes == null) return null;
  return PickedDocument(file.name, bytes);
}

/// Asks where to save [bytes] (e.g. a report) and writes the file.
/// Returns the saved path, or null when cancelled.
Future<String?> saveDocument(String fileName, Uint8List bytes) async {
  final path = await FilePicker.platform.saveFile(
    dialogTitle: 'Save file',
    fileName: fileName,
    bytes: bytes,
  );
  if (path == null) return null;
  // Desktop platforms only return the chosen path; write the file there.
  final file = File(path);
  if (!await file.exists() || await file.length() == 0) {
    await file.writeAsBytes(bytes, flush: true);
  }
  return path;
}
