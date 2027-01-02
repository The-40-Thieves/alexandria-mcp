import type { LibraryResult } from '../types.ts';
import type { CitationGrade } from '../utils/citationGrade.ts';
import { CITATION_BRACKET_RE } from '../utils/promptData.ts';
import { trustScore } from '../utils/researchTrust.ts';
import { expand, stance } from './citationAnalysis.ts';
import type { ResearchClaim } from './researchClaims.ts';

export type GraphInfo = Pick<Awaited<ReturnType<typeof expand>>, 'links' | 'failures'>;
export async function graphPool<T extends LibraryResult & { score: number }>(
  direct: T[],
  limit: number,
  read?: Parameters<typeof expand>[2],
) {
  // Never submit knowledge-base ids, cached chunks, web URLs or queries to graph providers.
  const seeds = direct.filter(
    (p) =>
      ['arxiv', 'crossref', 'openalex', 'semanticscholar', 'pubmed', 'opencitations'].includes(
        p.source,
      ) &&
      !p.fullText &&
      ((p.doi && /^10\.\d{4,9}\/\S+$/i.test(p.doi)) ||
        /^10\.\d{4,9}\/\S+$/i.test(p.id) ||
        (p.source === 'arxiv' &&
          /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})$/i.test(p.id.replace(/v\d+$/i, ''))) ||
        (p.source === 'openalex' && /^(?:https:\/\/openalex.org\/)?W\d+$/i.test(p.id))),
  );
  const { results: found, links, failures } = await expand(seeds, Math.min(10, limit), read);
  const results = found.filter(
    (link) => !direct.some((p) => p.source === link.source && p.id === link.id),
  );
  const seen = new Set<string>();
  const merged: (LibraryResult & { score: number })[] = [];
  const add = (p: LibraryResult & { score: number }) => {
    const id = p.source + ':' + p.id;
    const key = (p.doi ?? p.id).replace(/^https?:\/\/doi.org\//i, '').toLowerCase();
    const d = key.startsWith('10.') ? key : id;
    if (seen.has(id) || seen.has(d)) return;
    seen.add(id);
    seen.add(d);
    merged.push(p);
  };
  for (const [i, p] of direct.entries()) {
    add(p);
    const linked = results.at(i);
    if (linked) add({ ...linked, score: p.score / 2 });
  }
  for (const p of results.slice(direct.length)) add({ ...p, score: 0 });
  return { ranked: merged, graph: { links, failures } };
}
export function evidenceTier(
  c: ResearchClaim,
  claims: ResearchClaim[],
  path = new Set<string>(),
): CitationGrade['tier'] {
  if (path.has(c.id)) return 'D';
  const next = new Set([...path, c.id]);
  const inputs = c.evidence
    .filter((e) => e.current)
    .map((e) => (e.grade && !e.grade.signals.retracted ? e.grade.tier : ('D' as const)));
  for (const id of c.dependsOn ?? []) {
    const parent = claims.find((x) => x.id === id);
    inputs.push(parent ? evidenceTier(parent, claims, next) : 'D');
  }
  return inputs.sort().at(-1) ?? 'D';
}
export function sourceLabel(g?: CitationGrade) {
  return !g
    ? 'ungraded'
    : trustScore(g) === -100
      ? 'withdrawn'
      : g.tier + ' ' + (g.signals.review?.status ?? 'unchecked');
}

type Document = { item: LibraryResult; text: string; grade?: CitationGrade };
export function selectEvidence<T extends Document>(input: T[]) {
  const rows = [...input].sort((a, b) => trustScore(b.grade) - trustScore(a.grade));
  const supported = rows.some(
    (r) =>
      r.grade &&
      ['A', 'B'].includes(r.grade.tier) &&
      !r.grade.signals.retracted &&
      (!r.grade.signals.review || r.grade.signals.review.status === 'clear'),
  );
  const review: T[] = [],
    selected: T[] = [];
  for (const r of rows) {
    const g = r.grade;
    const weak =
      g &&
      (g.tier === 'D' ||
        g.signals.sourceTier === 4 ||
        g.signals.review?.status === 'retracted' ||
        g.signals.retracted);
    if (supported && weak) review.push(r);
    else selected.push(r);
  }
  return { selected, review };
}
export function traceText(
  answer: string,
  sources: { n: number; source: string; id: string; text?: string }[],
) {
  return answer
    .split(/\n+|(?<=[.!?])\s+(?!\[\d)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((text) => {
      const markers = [...text.matchAll(CITATION_BRACKET_RE)];
      const ids = [
        ...new Set(
          markers.flatMap((m) => m[1].split(',').map(Number)).filter((n) => n > 0 && n <= 99),
        ),
      ];
      const refs = ids.filter((n) => sources.some((s) => s.n === n));
      const statement = text
        .replace(CITATION_BRACKET_RE, '')
        .replace(/\s+([.!?])/g, '$1')
        .trim();
      const locations = refs.map((n) => {
        const row = sources.find((r) => r.n === n);
        if (!row) throw Error('Unknown source number');
        const { source, id } = row;
        const body = row.text ?? '';
        const offset = statement ? body.indexOf(statement) : -1;
        const literal =
          offset >= 0 &&
          body.lastIndexOf(statement) === offset &&
          (!offset || /[.!?。！？\n]\s*$/u.test(body.slice(0, offset))) &&
          (offset + statement.length === body.length || /[.!?。！？]$/u.test(statement));
        return {
          n,
          source,
          id,
          untrusted: true,
          ...(literal
            ? { scope: 'exact sentence', start: offset, end: offset + statement.length }
            : {
                scope: body ? 'retrieved excerpt' : 'work only',
                ...(body ? { start: 0, end: body.length } : {}),
              }),
        };
      });
      return {
        text,
        kind: /^\s*inference\b/i.test(text) ? 'inference' : 'generated',
        refs,
        locations,
        anchored: refs.length > 0 && refs.length === ids.length,
        literal:
          refs.length > 0 &&
          refs.length === ids.length &&
          locations.every((x) => x.scope === 'exact sentence'),
      };
    });
}
export function traceAnswer(answer: string, sources: Document[], review: Document[] = []) {
  const summarize = ({ item, text, grade }: Document) => {
    const cue = stance(text);
    const start = cue.cue ? text.indexOf(cue.cue) : -1;
    return {
      source: item.source,
      id: item.id,
      untrusted: true,
      scope: 'retrieved excerpt',
      start: 0,
      end: text.length,
      trust: sourceLabel(grade),
      cue: cue.cue,
      stance: cue.stance,
      ...(start >= 0 ? { cueStart: start, cueEnd: start + (cue.cue?.length ?? 0) } : {}),
    };
  };
  return {
    kind: 'generated',
    passages: sources.map((s, i) => ({ ...summarize(s), n: i + 1 })),
    reviewOnly: review.map(summarize),
    claims: traceText(
      answer,
      sources.map(({ item, text }, i) => ({ n: i + 1, source: item.source, id: item.id, text })),
    ),
  };
}
