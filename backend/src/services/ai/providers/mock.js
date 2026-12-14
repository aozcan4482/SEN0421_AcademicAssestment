'use strict';

/**
 * Built-in rule-based generator. Works offline and returns the same output
 * for the same text, so tests and demonstrations are repeatable. It answers
 * in the same JSON format as the real models and goes through the same
 * validation.
 */
const SKIP =
  /^(amaç|kapsam|dayanak|tanımlar|yürürlük|yürütme|purpose|scope|definitions|entry into force|enforcement)(?!\p{L})/iu;
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/u;

const firstNumber = (re, text) => {
  const m = re.exec(text);
  return m ? Number(m[1] || m[2]) : null;
};

const RULES = [
  {
    check: 'ADVISOR_NOT_JURY',
    test: (t) => /(danışman|advisor|supervisor)/iu.test(t) && /(jüri|jury)/iu.test(t),
    section: ['Jüri oluşumu', 'Jury composition'],
    text: [
      'Proje danışmanları kendi projelerinin jürisinde yer almıyor mu?',
      'Are advisors excluded from the jury of their own project?',
    ],
  },
  {
    check: 'MIN_JURY_PER_PROJECT',
    test: (t) => /(jüri|jury)/iu.test(t) && /(en az|at least)\s+\d+/iu.test(t),
    params: (t) => ({
      min_count: Math.min(10, Math.max(1, firstNumber(/en az\s+(\d+)|at least\s+(\d+)/iu, t))),
    }),
    section: ['Jüri oluşumu', 'Jury composition'],
    text: [
      (p) => `Her projeye en az ${p.min_count} jüri üyesi atanmış mı?`,
      (p) => `Does every project have at least ${p.min_count} jury members?`,
    ],
  },
  {
    check: 'WEIGHTS_SUM_TO_ONE',
    test: (t) => /(ağırlık|weight)/iu.test(t),
    section: ['Puanlama', 'Scoring'],
    text: [
      'Değerlendirme kriterlerinin ağırlıkları toplamı %100 mü?',
      'Do the criterion weights add up to 100%?',
    ],
  },
  {
    check: 'ALL_STUDENTS_SCORED',
    test: (t) => /(her öğrenci|each student|every student|ayrı ayrı|individually)/iu.test(t),
    section: ['Puanlama', 'Scoring'],
    text: [
      'Her öğrenci, atanan her jüri üyesi tarafından ayrı ayrı puanlanmış mı?',
      'Was every student scored individually by every assigned jury member?',
    ],
  },
  {
    check: 'SUBMISSION_DEADLINE',
    test: (t) =>
      /\d+\s*(iş\s+)?(gün|days?)/iu.test(t) && /(puan|not|teslim|score|grade|submit)/iu.test(t),
    params: (t) => ({
      days_after_exam: Math.min(60, firstNumber(/(\d+)\s*(?:iş\s+)?gün|(\d+)\s*days?/iu, t)),
    }),
    section: ['Süreler', 'Deadlines'],
    text: [
      (p) => `Tüm puanlar sınavdan sonraki ${p.days_after_exam} gün içinde gönderilmiş mi?`,
      (p) => `Were all scores submitted within ${p.days_after_exam} days after the exam?`,
    ],
  },
  {
    check: 'SCORE_CHANGES_LOGGED',
    test: (t) => /(değişiklik|change)/iu.test(t) && /(onay|kayıt|approv|record|log)/iu.test(t),
    section: ['Kayıt ve izlenebilirlik', 'Records and traceability'],
    text: [
      'Gönderilmiş puanlardaki her değişiklik onaylı bir talebe dayanıyor mu?',
      'Is every change to submitted scores backed by an approved request?',
    ],
  },
];

function generate(clauses) {
  const sections = new Map();
  const add = (title, q) => {
    if (!sections.has(title)) sections.set(title, []);
    sections.get(title).push(q);
  };

  for (const c of clauses) {
    if (c.heading && SKIP.test(c.heading)) continue;
    const lang = TURKISH.test(c.text) ? 0 : 1;
    let matched = false;
    for (const rule of RULES) {
      if (!rule.test(c.text)) continue;
      matched = true;
      const parameters = rule.params ? rule.params(c.text) : {};
      const text =
        typeof rule.text[lang] === 'function' ? rule.text[lang](parameters) : rule.text[lang];
      add(rule.section[lang], {
        clause_no: c.clause_no,
        text,
        mode: 'auto',
        check_type: rule.check,
        parameters,
      });
    }
    if (!matched) {
      const excerpt = c.text.replace(/^\(\d+\)\s*/, '').slice(0, 160);
      add(lang === 0 ? 'Diğer yükümlülükler' : 'Other obligations', {
        clause_no: c.clause_no,
        text:
          lang === 0
            ? `Madde ${c.clause_no} hükmüne uyulduğu belgelerle gösterilebiliyor mu? (${excerpt})`
            : `Can compliance with clause ${c.clause_no} be shown with evidence? (${excerpt})`,
        mode: 'manual',
        check_type: null,
      });
    }
  }
  return { sections: [...sections].map(([title, questions]) => ({ title, questions })) };
}

/** Rule-based CAPA suggestion: the same structure for every finding. */
function suggestCapa(findings) {
  return {
    items: findings.map((f) => {
      const tr = TURKISH.test(`${f.clause_text} ${f.question}`);
      return {
        ref: f.ref,
        root_cause: tr
          ? `Madde ${f.clause_no} gereği süreçte izlenmiyor; uygulamayı kontrol eden bir adım veya sorumlu tanımlı değil.`
          : `The requirement of clause ${f.clause_no} is not monitored in the process; no step or owner checks it.`,
        action: tr
          ? `Madde ${f.clause_no} için süreç adımı ve sorumlu tanımlanmalı, ilgili kayıtlar düzeltilmeli ve sistemde kontrol edilmelidir.`
          : `Define a process step and an owner for clause ${f.clause_no}, correct the affected records and check them in the system.`,
      };
    }),
  };
}

async function complete(prompt, options) {
  if (options.task === 'capa') return JSON.stringify(suggestCapa(options.findings));
  return JSON.stringify(generate(options.clauses));
}

module.exports = { complete, generate, suggestCapa };
