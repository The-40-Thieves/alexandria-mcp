// Task 7: local bibliography export for library_citations. BibTeX, RIS,
// and APA are all generated synchronously from a LibraryResult's own
// fields - no network calls here. library_citations.ts layers an async
// preference on top for BibTeX specifically (Crossref's own BibTeX via
// content negotiation, when the item's DOI is known and the fetch
// succeeds), but that preference lives in the tool, not here: this module
// stays a pure formatter so it's trivially testable and reusable without a
// network stub.
import { createHash } from 'node:crypto';
import type { LibraryResult } from '../types.ts';

export type BibliographyStyle = 'bibtex' | 'ris' | 'apa';

function sanitizeKey(s: string): string {
  return s.replace(/[^a-zA-Z0-9]/g, '');
}

// A short, human-readable BibTeX key: first author's surname + year +
// first word of the title, falling back to source+id when authors/title
// don't yield anything usable (e.g. an OpenCitations stub with no author).
function citeKey(item: LibraryResult): string {
  const authorPart = item.authors[0]?.trim().split(/\s+/).pop() ?? '';
  const titlePart = item.title.trim().split(/\s+/)[0] ?? '';
  const key = sanitizeKey(`${authorPart}${item.year ?? ''}${titlePart}`);
  return key || sanitizeKey(`${item.source}${item.id}`) || 'work';
}

function itemUrl(item: LibraryResult): string | undefined {
  return item.previewUrl ?? item.url;
}

function toBibtex(item: LibraryResult): string {
  const fields: string[] = [`  title = {${item.title}}`];
  if (item.authors.length) fields.push(`  author = {${item.authors.join(' and ')}}`);
  if (item.year !== undefined) fields.push(`  year = {${item.year}}`);
  const url = itemUrl(item);
  if (url) fields.push(`  url = {${url}}`);
  fields.push(`  note = {${item.source}:${item.id}}`);
  return `@article{${citeKey(item)},\n${fields.join(',\n')}\n}`;
}

function toRis(item: LibraryResult): string {
  const lines: string[] = ['TY  - JOUR', `TI  - ${item.title}`];
  for (const author of item.authors) lines.push(`AU  - ${author}`);
  if (item.year !== undefined) lines.push(`PY  - ${item.year}`);
  const url = itemUrl(item);
  if (url) lines.push(`UR  - ${url}`);
  lines.push(`ID  - ${item.source}:${item.id}`);
  lines.push('ER  - ');
  return lines.map((line) => line.replace(/[\r\n\u0085\u2028\u2029]+/gu, ' ')).join('\n');
}

function toApa(item: LibraryResult): string {
  const authors = item.authors.length ? item.authors.join(', ') : item.source;
  const year = item.year !== undefined ? `(${item.year})` : '(n.d.)';
  const url = itemUrl(item);
  return `${authors} ${year}. ${item.title}.${url ? ` ${url}` : ''}`;
}

const FORMATTERS = new Map<BibliographyStyle, (item: LibraryResult) => string>([
  ['bibtex', toBibtex],
  ['ris', toRis],
  ['apa', toApa],
]);

// Resolve keys once, after DOI content negotiation. Reserve all original keys
// first so a suffix can never collide with another work's unique key.
export function uniqueBibtex(items: LibraryResult[], entries: string[]): string {
  const keyPattern = /^(\s*@\w+\s*[{(]\s*)([^,\s{}()]+)(?=\s*[,})])/u;
  const records = items.map((item, i) => {
    const raw = entries.at(i) ?? '';
    const entry = keyPattern.test(raw) ? raw : toBibtex(item);
    const key = entry.match(keyPattern)?.[2] ?? citeKey(item);
    return { entry, key, item };
  });
  const counts = new Map<string, number>();
  for (const { key } of records)
    counts.set(key.toLowerCase(), (counts.get(key.toLowerCase()) ?? 0) + 1);
  const reserved = new Set(counts.keys());
  return records
    .map(({ entry, key, item }) => {
      if (counts.get(key.toLowerCase()) === 1) return entry;
      const suffix = createHash('sha256')
        .update(JSON.stringify([item.source, item.id]))
        .digest('hex')
        .slice(0, 12);
      const base = key + '-' + suffix;
      let next = base,
        index = 1;
      while (reserved.has(next.toLowerCase())) next = base + '-' + ++index;
      reserved.add(next.toLowerCase());
      return entry.replace(keyPattern, (_, prefix) => prefix + next);
    })
    .join('\n\n');
}

// Formats each item independently and joins them with a blank line -
// a valid multi-entry BibTeX/RIS file, or a plain list of APA references.
export function formatBibliography(items: LibraryResult[], style: BibliographyStyle): string {
  const formatter = FORMATTERS.get(style);
  if (!formatter) throw Error('Unknown bibliography style');
  const entries = items.map(formatter);
  return style === 'bibtex' ? uniqueBibtex(items, entries) : entries.join('\n\n');
}
