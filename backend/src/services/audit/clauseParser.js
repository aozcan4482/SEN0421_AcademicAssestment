'use strict';

/**
 * Splits regulation text into numbered clauses (AUD-FR-02).
 *
 * Recognises the usual Turkish and English article markers:
 *   "MADDE 3 – (1) ..."   "Madde 3- ..."   "Article 3 ..."   "Md. 3 ..."
 * A short line directly above a marker (e.g. "Jüri oluşturulması") is kept as
 * the clause heading; chapter titles ("İKİNCİ BÖLÜM") are skipped. When a
 * text has no markers at all, its paragraphs are used as clauses so that any
 * regulation can still be analysed.
 */
const MARKER = /^\s*(?:MADDE|Madde|ARTICLE|Article|Md\.)\s+(\d+[A-Za-z]?)\s*[–—\-:.]?\s*(.*)$/u;
const CHAPTER = /^\s*([A-ZÇĞİÖŞÜ]+(\s+[A-ZÇĞİÖŞÜ]+)*\s+BÖLÜM|CHAPTER\s+\w+|PART\s+\w+)\s*$/u;
const PAGE_FOOTER = /^\s*(--\s*\d+\s+of\s+\d+\s*--|\d+\s*\/\s*\d+|Sayfa\s+\d+.*)\s*$/iu;

const MAX_CLAUSES = 300;
const MAX_CLAUSE_LENGTH = 5000;

function normalise(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/­/g, '') // soft hyphens
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .filter((line) => !PAGE_FOOTER.test(line))
    .join('\n');
}

const looksLikeHeading = (line) =>
  line.length > 0 && line.length <= 80 && !/[.:;]$/.test(line) && !CHAPTER.test(line);

function joinLines(lines) {
  return lines
    .join('\n')
    .replace(/(\S)-\n(\S)/g, '$1$2') // words broken across lines
    .replace(/\n(?!\(\d+\))/g, ' ') // keep "(2)" sub-paragraphs on new lines
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MAX_CLAUSE_LENGTH);
}

function parseByMarkers(lines) {
  const clauses = [];
  let current = null;
  let pendingHeading = null;
  let chapterTitleNext = false;
  for (const raw of lines) {
    const line = raw.trim();
    const m = MARKER.exec(line);
    if (m) {
      if (current) clauses.push(current);
      current = { clause_no: m[1], heading: pendingHeading, lines: m[2] ? [m[2]] : [] };
      pendingHeading = null;
      chapterTitleNext = false;
      continue;
    }
    if (!line) continue;
    if (CHAPTER.test(line)) {
      // "İKİNCİ BÖLÜM" is followed by the chapter's own title: skip both.
      pendingHeading = null;
      chapterTitleNext = true;
      continue;
    }
    if (chapterTitleNext && looksLikeHeading(line)) {
      chapterTitleNext = false;
      continue;
    }
    if (
      current &&
      current.lines.length > 0 &&
      looksLikeHeading(line) &&
      /^[A-ZÇĞİÖŞÜ]/u.test(line)
    ) {
      // A short capitalised line after a clause is the heading of the next one.
      pendingHeading = pendingHeading ? `${pendingHeading} ${line}` : line;
      continue;
    }
    if (current) {
      if (pendingHeading) {
        current.lines.push(pendingHeading);
        pendingHeading = null;
      }
      current.lines.push(line);
    } else if (looksLikeHeading(line)) {
      pendingHeading = line;
    }
  }
  if (current) clauses.push(current);
  return clauses;
}

function parseByParagraphs(text) {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 20)
    .map((p, i) => ({ clause_no: `P${i + 1}`, heading: null, lines: p.split('\n') }));
}

/**
 * @param {string} text
 * @returns {Array<{ position: number, clause_no: string, heading: string|null, text: string }>}
 */
function parseClauses(text) {
  const clean = normalise(text);
  let raw = parseByMarkers(clean.split('\n'));
  if (raw.length === 0) raw = parseByParagraphs(clean);

  const seen = new Map();
  return raw
    .map((c) => ({ ...c, text: joinLines(c.lines) }))
    .filter((c) => c.text.length > 0)
    .slice(0, MAX_CLAUSES)
    .map((c, i) => {
      // Duplicate numbers (e.g. a repeated "MADDE 1") get a suffix to stay unique.
      const n = (seen.get(c.clause_no) || 0) + 1;
      seen.set(c.clause_no, n);
      return {
        position: i + 1,
        clause_no: n === 1 ? c.clause_no : `${c.clause_no}-${n}`,
        heading: c.heading ? c.heading.slice(0, 300) : null,
        text: c.text,
      };
    });
}

module.exports = { parseClauses };
