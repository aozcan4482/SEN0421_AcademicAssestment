import 'package:academic_assessment/models/audit.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('regulation detail with clauses and question sets', () {
    final d = RegulationDetail.fromJson(const {
      'regulation': {
        'regulation_id': 3,
        'title': 'Proje Değerlendirme Yönergesi',
        'version': '1.0',
        'effective_date': '2026-09-01T00:00:00.000Z',
        'uploaded_at': '2026-12-01T10:00:00.000Z',
      },
      'clauses': [
        {
          'clause_id': 11,
          'clause_no': '3',
          'heading': 'Jüri oluşturulması',
          'text': 'En az 2 öğretim üyesi.'
        },
        {
          'clause_id': 12,
          'clause_no': '4',
          'heading': null,
          'text': 'Puanlama.'
        },
      ],
      'question_sets': [
        {
          'question_set_id': 5,
          'status': 'Approved',
          'ai_provider': 'gemini',
          'ai_model': 'gemini-2.5-flash',
          'question_count': 7
        },
      ],
    });
    expect(d.regulation.effectiveDate, '2026-09-01');
    expect(d.clauses.first.label, '3 · Jüri oluşturulması');
    expect(d.clauses.last.label, 'Clause 4');
    expect(d.questionSets.single.isApproved, isTrue);
  });

  test('check types with parameter ranges', () {
    final c = CheckType.fromJson(const {
      'check_type': 'MIN_JURY_PER_PROJECT',
      'description': 'At least n jury members.',
      'parameters': {
        'min_count': {'type': 'integer', 'required': true, 'min': 1, 'max': 10},
      },
    });
    expect(c.parameters['min_count'], (min: 1, max: 10));
  });

  test('audit detail with answers, evidence, findings and CAPA', () {
    final d = AuditDetail.fromJson(const {
      'audit': {
        'audit_id': 9,
        'title': 'Güz denetimi',
        'status': 'Completed',
        'auditor_id': 4,
        'auditor_name': 'Demo Auditor',
        'regulation_title': 'Yönerge',
        'regulation_version': '1.0',
        'period_start': '2026-12-01',
        'period_end': '2026-12-31',
        'compliance_rate': 66.67,
      },
      'summary': {
        'total': 3,
        'answered': 3,
        'compliant': 2,
        'nonconforming': 1,
        'not_applicable': 0,
        'compliance_rate': 66.67
      },
      'questions': [
        {
          'question_id': 1,
          'clause_id': 11,
          'clause_no': '3',
          'section': 'Jüri',
          'text': 'Her projede en az 2 jüri var mı?',
          'mode': 'auto',
          'check_type': 'MIN_JURY_PER_PROJECT',
          'parameters': {'min_count': 2},
          'answer_id': 21,
          'result': 'nonconforming',
          'source': 'auto',
          'details': {
            'evaluated': 4,
            'violations': [
              {'project_id': 7, 'jury_count': 1}
            ]
          },
          'evidence': [],
        },
        {
          'question_id': 2,
          'clause_id': 12,
          'clause_no': '7',
          'section': 'Genel',
          'text': 'Senato kararı var mı?',
          'mode': 'manual',
          'check_type': null,
          'parameters': {},
          'answer_id': 22,
          'result': 'compliant',
          'source': 'manual',
          'note': 'Karar görüldü.',
          'details': {},
          'evidence': [
            {'evidence_id': 3, 'original_name': 'karar.pdf', 'size_bytes': 2048}
          ],
        },
      ],
      'findings': [
        {
          'finding_id': 5,
          'question': 'Her projede en az 2 jüri var mı?',
          'clause_no': '3',
          'severity': 'major',
          'description': '1 record(s) do not meet the requirement.',
          'capa': [
            {
              'capa_id': 8,
              'root_cause': 'Kontrol yok.',
              'action': 'Atama kontrol edilmeli.',
              'state': 'Open',
              'suggested_by': 'mock',
              'owner_id': null,
              'due_date': null,
              'overdue': false,
              'due_soon': false
            },
          ],
        },
      ],
    });
    expect(d.audit.complianceRate, 66.67);
    expect(d.answered, 3);
    expect(d.questions.first.violationCount, 1);
    expect(d.questions.first.isAuto, isTrue);
    expect(d.questions.last.evidence.single.name, 'karar.pdf');
    expect(d.findings.single.capa.single.nextOwnerState, 'In Progress');
  });

  test('CAPA task with history and owner moves', () {
    final t = CapaTask.fromJson(const {
      'capa_id': 8,
      'root_cause': 'r',
      'action': 'a',
      'state': 'In Progress',
      'suggested_by': 'gemini',
      'owner_id': 1,
      'owner_name': 'Admin',
      'due_date': '2026-12-20',
      'overdue': true,
      'due_soon': false,
      'auditor_id': 4,
      'updates': [
        {
          'note': 'Başlandı',
          'state_from': 'Open',
          'state_to': 'In Progress',
          'author_name': 'Admin'
        },
        {'note': 'Not', 'state_from': null, 'state_to': null},
      ],
      'evidence': [],
    });
    expect(t.nextOwnerState, 'Completed');
    expect(t.overdue, isTrue);
    expect(t.updates.map((u) => u.stateTo), ['In Progress', null]);
    expect(
        CapaTask.fromJson(const {
          'capa_id': 1,
          'root_cause': 'r',
          'action': 'a',
          'state': 'Completed'
        }).nextOwnerState,
        isNull);
  });
}
