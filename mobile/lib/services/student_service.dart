import '../models/student_result.dart';
import 'api_client.dart';

/// Student operations: own projects and published results.
class StudentService {
  StudentService(this._api);

  final ApiClient _api;

  Future<List<StudentProjectResult>> listResults() async {
    final json = await _api.get('/student/results') as List<dynamic>;
    return json
        .map((r) => StudentProjectResult.fromJson(r as Map<String, dynamic>))
        .toList();
  }
}
