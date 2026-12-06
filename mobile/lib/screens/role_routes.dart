import '../models/user.dart';
import 'admin/admin_home_screen.dart';
import 'home_screen.dart';
import 'student_results_screen.dart';

/// The first screen of each role, or null when the role has no mobile
/// screens (auditors use the audit module of the API).
String? homeRouteFor(AppUser user) {
  switch (user.role) {
    case 'Admin':
      return AdminHomeScreen.route;
    case 'Jury':
      return HomeScreen.route;
    case 'Student':
      return StudentResultsScreen.route;
    default:
      return null;
  }
}

const unsupportedRoleMessage =
    'This account type is not available in the mobile app yet.';
