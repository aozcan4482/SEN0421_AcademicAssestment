'use strict';

const fs = require('fs');
const path = require('path');
const { parseClauses } = require('../../src/services/audit/clauseParser');

const SAMPLE = fs.readFileSync(path.join(__dirname, '../fixtures/sample-directive.txt'), 'utf8');

describe('clause parser', () => {
  test('splits a Turkish directive into numbered clauses with headings', () => {
    const clauses = parseClauses(SAMPLE);
    expect(clauses.map((c) => c.clause_no)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(clauses[2].heading).toBe('Jüri oluşturulması');
    expect(clauses[2].text).toMatch(/en az 2 öğretim üyesinden/);
    // Sub-paragraphs stay inside their clause, chapter titles are not headings.
    expect(clauses[2].text).toMatch(/\n\(2\) Projenin danışmanı/);
    expect(clauses.map((c) => c.heading)).not.toContain('Değerlendirme');
  });

  test('recognises English article markers and joins wrapped lines', () => {
    const clauses = parseClauses(
      'Jury\nArticle 1 - Each project has at least\ntwo jury members.\nArticle 2: Scores are final.'
    );
    expect(clauses).toEqual([
      {
        position: 1,
        clause_no: '1',
        heading: 'Jury',
        text: 'Each project has at least two jury members.',
      },
      { position: 2, clause_no: '2', heading: null, text: 'Scores are final.' },
    ]);
  });

  test('keeps duplicate clause numbers unique', () => {
    const nos = parseClauses('MADDE 1 – Bir.\nMADDE 1 – İki.').map((c) => c.clause_no);
    expect(nos).toEqual(['1', '1-2']);
  });

  test('falls back to paragraphs when there are no markers', () => {
    const clauses = parseClauses(
      'Birinci paragraf yeterince uzun.\n\nİkinci paragraf da uzun bir metin.'
    );
    expect(clauses.map((c) => c.clause_no)).toEqual(['P1', 'P2']);
  });

  test('returns nothing for text without content', () => {
    expect(parseClauses('kısa')).toEqual([]);
  });
});
