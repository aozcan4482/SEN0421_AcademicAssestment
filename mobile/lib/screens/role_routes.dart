import '../models/user.dart';
import 'admin/admin_home_screen.dart';
import 'audit/auditor_home_screen.dart';
import 'home_screen.dart';
import 'student_results_screen.dart';

/// The first screen of each role, or null for an unknown role.
String? homeRouteFor(AppUser user) {
  switch (user.role) {
    case 'Admin':
      return AdminHomeScreen.route;
    case 'Jury':
      return HomeScreen.route;
    case 'Student':
      return StudentResultsScreen.route;
    case 'Auditor':
      return AuditorHomeScreen.route;
    default:
      return null;
  }
}

const unsupportedRoleMessage =
    'This account type is not available in the mobile app yet.';
