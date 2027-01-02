import { CITATION_BRACKET_RE } from './promptData.ts';

// Restrict the check to explicit bibliographic claims. A description of what
// a study found still requires the usual warrant judge.
const titleField =
  /^(?:(?:the\s+exact\s+title|the\s+title|exact\s+title|title)\s*(?:is\b|:)|(?:the|this)\s+(?:paper|article|study|book|work)\s+is\s+(?:titled|entitled)\b)\s*/iu;
const quoted = /^(?:“[^”\n]+”|"[^"\n]+")/u;

// Parse one marker at a time. Requiring a marker after a quoted title avoids
// treating an ordinary sentence ending in a quotation as bibliographic proof.
function markerEnd(text: string, start: number) {
  const first = /\[\d{1,3}/uy;
  const next = /\s*,\s*\d{1,3}/uy;
  let end = start;
  while (text.charAt(end) === '[') {
    first.lastIndex = end;
    if (!first.test(text)) break;
    let cursor = first.lastIndex;
    next.lastIndex = cursor;
    while (next.test(text)) cursor = next.lastIndex;
    if (text.charAt(cursor) !== ']') break;
    end = cursor + 1;
    while (/\s/u.test(text.charAt(end))) end++;
  }
  return end;
}
export function endsWithMarkers(text: string) {
  const start = text.search(/\S/u);
  if (start <= 0) return false;
  const end = markerEnd(text, start);
  return end > start && (end === text.length || /[.!?]/u.test(text.charAt(end)));
}

export function* quotedTitleClaims(text: string) {
  const boundary = /(?:^|(?<=[.!?])\s+)(?=the\b|this\b|exact\b|title\b)/giu;
  let consumed = 0;
  for (const match of text.matchAll(boundary)) {
    if (match.index < consumed) continue;
    const start = match.index + match[0].length;
    const lead = titleField.exec(text.slice(start));
    if (!lead) continue;
    const valueStart = start + lead[0].length;
    const value = quoted.exec(text.slice(valueStart));
    if (!value) continue;
    let afterTitle = valueStart + value[0].length;
    while (/\s/u.test(text.charAt(afterTitle))) afterTitle++;
    let end = markerEnd(text, afterTitle);
    if (end === afterTitle) continue;
    if (/[.!?]/u.test(text.charAt(end))) end++;
    else while (end > afterTitle && /\s/u.test(text.charAt(end - 1))) end--;
    if (end < text.length && !/\s/u.test(text.charAt(end))) continue;
    consumed = end;
    yield { start: match.index, end, sentence: text.slice(start, end) };
  }
}

function fieldValue(text: string) {
  const prefix = titleField.exec(text);
  if (!prefix) return undefined;
  const value = text.slice(prefix[0].length);
  return /[\r\n\u2028\u2029]/u.test(value) ? undefined : value;
}

function canonical(value: string) {
  return (
    value
      .normalize('NFC')
      .trim()
      // A final sentence period can sit outside the quotation. Preserve ellipses.
      .replace(/(?<!\.)\.$/u, '')
      .trim()
      .replace(/^(?:"(.+)"|“(.+)”|'(.+)'|‘(.+)’)$/u, '$1$2$3$4')
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .replace(/[‐‑–—]/gu, '-')
      .replace(/\s+/gu, ' ')
      .trim()
      .toLowerCase()
  );
}

// Use the same narrow field grammar for routing exact metadata queries.
export function isTitleClaim(claim: string): boolean {
  return fieldValue(claim.trim()) !== undefined;
}

// A veto only. Never turn a weak or unsupported judgment into a positive.
// No reference to a fixture, the expected work ID, a label or the split.
export function titleMismatch(sentence: string, evidence: string, title?: string): boolean {
  const claim = fieldValue(sentence.replace(CITATION_BRACKET_RE, '').trim());
  if (claim === undefined) return false;
  const expected = canonical(claim);
  if (!/[\p{L}\p{N}]/u.test(expected) || !evidence.trim()) return true;
  const explicit = fieldValue(evidence.trim().split(/\r?\n/, 1)[0]);
  if (explicit !== undefined && canonical(explicit) !== expected) return true;
  if (title?.trim()) return canonical(title) !== expected;
  return explicit === undefined && canonical(evidence) !== expected;
}
