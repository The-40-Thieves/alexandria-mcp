import { CITATION_BRACKET_RE } from './promptData.ts';

// Restrict the check to explicit bibliographic claims. A description of what
// a study found still requires the usual warrant judge.
const titleLead =
  /(?:(?:the\s+)?(?:exact\s+)?title\s*(?:is\b|:)|(?:the|this)\s+(?:paper|article|study|book|work)\s+is\s+(?:titled|entitled)\b)\s*/u;
const titleField = new RegExp(`^${titleLead.source}(.*)$`, 'iu');
const quoted = /(?:“[^”\n]+”|"[^"\n]+")/u;
export const quotedTitleClaims = new RegExp(
  String.raw`(?:^|(?<=[.!?])\s+)(${titleLead.source}${quoted.source}\s*(?:${CITATION_BRACKET_RE.source}\s*)+[.!?]?)(?=\s|$)`,
  'giu',
);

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
  return titleField.test(claim.trim());
}

// A veto only. Never turn a weak or unsupported judgment into a positive.
// No reference to a fixture, the expected work ID, a label or the split.
export function titleMismatch(sentence: string, evidence: string, title?: string): boolean {
  const claim = titleField.exec(sentence.replace(CITATION_BRACKET_RE, '').trim());
  if (!claim) return false;
  const expected = canonical(claim[1]);
  if (!/[\p{L}\p{N}]/u.test(expected) || !evidence.trim()) return true;
  const explicit = titleField.exec(evidence.trim().split(/\r?\n/, 1)[0]);
  if (explicit && canonical(explicit[1]) !== expected) return true;
  if (title?.trim()) return canonical(title) !== expected;
  return !explicit && canonical(evidence) !== expected;
}
