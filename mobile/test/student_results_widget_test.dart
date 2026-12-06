import 'package:academic_assessment/models/student_result.dart';
import 'package:academic_assessment/screens/student_results_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

Widget _card(StudentProjectResult r) =>
    MaterialApp(home: Scaffold(body: StudentResultCard(result: r)));

void main() {
  testWidgets('shows the score only after publication', (tester) async {
    await tester.pumpWidget(_card(const StudentProjectResult(
        projectId: 1,
        projectName: 'Library Seat Tracker',
        status: 'Completed',
        published: false)));
    expect(find.text('Awaiting results'), findsOneWidget);
    expect(find.text('–'), findsOneWidget);

    await tester.pumpWidget(_card(const StudentProjectResult(
        projectId: 1,
        projectName: 'Library Seat Tracker',
        status: 'Completed',
        published: true,
        finalScore: 86.25)));
    expect(find.text('Published'), findsOneWidget);
    expect(find.text('86.25'), findsOneWidget);
  });
}
