import type { LibraryResult } from '../types.ts';
import { gradeCitation, sourceTierFor } from '../utils/citationGrade.ts';
import { libraryCitations } from './libraryCitations.ts';
import { reconcile } from './paperIdentity.ts';

function doi(r: LibraryResult) {
  const value =
    r.doi ??
    [r.id, r.previewUrl, r.url].find(
      (u) => u && /^10\.\d{4,9}\//.test(u.replace(/^https?:\/\/doi\.org\//i, '')),
    );
  return value?.replace(/^https?:\/\/doi\.org\//i, '');
}
export function bibliography(rows: LibraryResult[]) {
  return rows.map((r) => {
    const type =
      (
        {
          courtlistener: 'legal_case',
          govinfo: 'report',
          gutenberg: 'book',
          arxiv: 'manuscript',
          crossref: 'article-journal',
          openalex: 'article',
        } as Record<string, string>
      )[r.source] ?? 'document';
    const legal =
      r.source === 'courtlistener' && r.reporter && r.year
        ? [r.title, r.reporter].join(', ') +
          ' (' +
          [r.subjects?.[0], r.year].filter(Boolean).join(' ') +
          ').'
        : undefined;
    const government =
      r.source === 'govinfo' && r.year && r.authors.length
        ? [r.authors.join(', '), r.title, r.id].join(', ') + ' (' + r.year + ').'
        : undefined;
    const grade = gradeCitation({
      sourceTier: sourceTierFor(r.source, r.cluster),
      year: r.year,
      fullTextVerified: false,
      retracted: r.withdrawn,
    });
    return {
      record: {
        type,
        id: r.source + ':' + r.id,
        title: r.title,
        author: r.authors.map((literal) => ({ literal })),
        issued: r.year ? { 'date-parts': [[r.year]] } : undefined,
        DOI: doi(r),
        URL: r.url ?? r.previewUrl,
        language: r.language,
        note: `${r.source}:${r.id}`,
        // Zotero cases cannot store archive fields. The note preserves the stable pair.
        archive: type === 'legal_case' ? undefined : r.source,
        archive_location: type === 'legal_case' ? undefined : r.id,
        authority: r.source === 'courtlistener' ? r.subjects?.[0] : undefined,
        references: r.reporter,
        number: r.source === 'govinfo' ? r.id : undefined,
      },
      grade: grade.tier,
      retraction:
        r.withdrawn === undefined ? 'unknown' : r.withdrawn ? 'retracted' : 'not flagged by source',
      citation: legal ?? government,
    };
  });
}
export function stance(passage: string) {
  const contrast =
    /\b(?:(?:does|did|do) not (?:support|confirm|replicate|corroborate)|not consistent with|contradict(?:s|ed)?|failed to (?:replicate|confirm)|did not (?:replicate|confirm)|inconsistent with|does not support|disagree(?:s|d)? with)\b/i;
  const support = /\b(?:replicates?|confirms?|supports?|consistent with|corroborates?)\b/i;
  const cue = passage.match(contrast) ?? passage.match(support);
  return {
    stance: contrast.test(passage) ? 'contrasting' : cue ? 'supporting' : 'mentioning',
    evidence: passage,
    cue: cue?.[0],
    confidence: cue ? 'medium' : 'low',
  };
}
type Direction = 'references' | 'citations' | 'similar';
async function collect(
  seeds: LibraryResult[],
  limit: number,
  directions: Direction[],
  read: (s: LibraryResult, d: Direction, k: number) => Promise<LibraryResult[]>,
) {
  const key = (r: LibraryResult) => doi(r)?.toLowerCase() ?? r.source + ':' + r.id;
  const failures: string[] = [];
  const links: { seed: string; direction: string; work: string }[] = [];
  const rows = [...seeds];
  for (const seed of seeds.slice(0, 2)) {
    for (const direction of directions) {
      try {
        const k = Math.min(10, limit);
        for (const item of (await read(seed, direction, k)).slice(0, k)) {
          rows.push(item);
          links.push({ seed: key(seed), direction, work: key(item) });
        }
      } catch {
        failures.push(key(seed) + ' ' + direction);
      }
    }
  }
  const { unique, conflicts } = reconcile(rows);
  function work(index: number) {
    const row = rows.at(index);
    if (!row || index < 0) throw Error('Missing citation result');
    return row;
  }
  const results = unique
    .filter((i) => i >= seeds.length)
    .slice(0, limit)
    .map(work);
  return {
    results,
    links,
    failures,
    conflicts: conflicts.map((c) => ({
      fields: c.fields,
      works: c.indices
        .map(work)
        .map(({ source, id, identifiers, doi }) => ({ source, id, identifiers, doi })),
    })),
  };
}
export async function expand(seeds: LibraryResult[], limit: number, read = libraryCitations) {
  return collect(
    seeds,
    limit,
    ['references', 'citations'],
    async (s, direction, k) =>
      (
        await read({
          source: s.source,
          id: doi(s) ?? s.id,
          direction: direction === 'references' ? 'references' : 'citations',
          limit: k,
        })
      ).results,
  );
}

export async function expandResearch(seeds: LibraryResult[], limit: number, intent: string) {
  const { neighbors } = await import('../sources/firecrawlResearch.ts');
  return collect(seeds, limit, ['references', 'citations', 'similar'], (s, d, k) =>
    neighbors(s.id, intent, d === 'citations' ? 'citers' : d, k),
  );
}
