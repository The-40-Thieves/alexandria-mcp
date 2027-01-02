// Public inputs only. Run in a fresh stdio process with both keys set.
import '../src/sources/all.ts';
import { normalizeArxiv } from '../src/sources/arxiv.ts';
import { authParam, normalizeOpenAlex } from '../src/sources/openalex.ts';
import { getAdapter } from '../src/sources/registry.ts';
import { expand, expandResearch } from '../src/tools/citationAnalysis.ts';
import { reconcile } from '../src/tools/paperIdentity.ts';
import type { LibraryResult } from '../src/types.ts';
import { httpQuote, measuredHttp } from '../src/utils/researchPrices.ts';

const papers = [
  ['1409.3215', 'Sequence to Sequence Learning with Neural Networks'],
  [
    '1502.03167',
    'Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift',
  ],
  ['1409.0473', 'Neural Machine Translation by Jointly Learning to Align and Translate'],
];
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const original = globalThis.fetch;
let requests = 0,
  nanos = 0;
globalThis.fetch = async (input, init) => {
  requests++;
  const q = httpQuote(input instanceof Request ? input.url : String(input), init?.headers);
  const r = await original(input, init);
  nanos += measuredHttp(q, r) ?? q.reserve ?? 0;
  return r;
};
async function oa(filter: string) {
  const url = new URL('https://api.openalex.org/works?' + authParam());
  url.searchParams.set('filter', filter);
  url.searchParams.set('per_page', '50');
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw Error('OpenAlex HTTP ' + r.status);
  return normalizeOpenAlex(await r.json());
}
function doi(row: LibraryResult) {
  const a = [row.id, ...(row.identifiers ?? [])].find((i) =>
    /^arxiv:\d{4}\.\d{4,5}$/i.test(i.replace(/v\d+$/i, '')),
  );
  return (a ? '10.48550/arxiv.' + a.slice(6).replace(/v\d+$/i, '') : row.doi)?.toLowerCase();
}
async function verify(rows: LibraryResult[]) {
  const keys = [
    ...new Set(
      rows.map(doi).filter((s): s is string => !!s && /^10\.\d{4,9}\/[\w./()-]+$/.test(s)),
    ),
  ];
  const found = keys.length ? await oa('doi:' + keys.join('|')) : [];
  return [
    ...new Set(
      rows.flatMap((row) => {
        const hit = found.find(
          (r) =>
            doi(r) === doi(row) &&
            normalize(row.title) &&
            normalize(row.title) === normalize(r.title),
        );
        return hit ? [hit.id] : [];
      }),
    ),
  ];
}
async function run() {
  if (!process.env.FIRECRAWL_API_KEY || !process.env.OPENALEX_API_KEY) throw Error('missing keys');
  const native = await fetch(
    'https://export.arxiv.org/api/query?id_list=' +
      papers.map((p) => p[0]).join(',') +
      '&max_results=3',
    { signal: AbortSignal.timeout(20000) },
  )
    .then(async (r) => (r.ok ? normalizeArxiv(await r.text()) : []))
    .catch(() => []);
  const seeds = await oa('doi:' + papers.map((p) => '10.48550/arxiv.' + p[0]).join('|'));
  const fc = getAdapter('firecrawl-research');
  for (const [id, title] of papers) {
    const seed: LibraryResult = { id, title, source: 'arxiv', authors: [], hasFullText: true };
    const matching = (rows: LibraryResult[]) =>
      rows.filter(
        (r) => normalize(r.title) === normalize(title) && reconcile([seed, r]).unique.length === 1,
      );
    const hits = await fc.search('"' + title + '"', 5);
    console.log(
      JSON.stringify({
        id,
        native: matching(native).length,
        oa: matching(seeds).map((r) => r.id),
        firecrawl: matching(hits).map((r) => r.id),
        top1: matching(hits.slice(0, 1)).length,
      }),
    );
    let prior: string[] = [];
    for (const kind of ['baseline', 'firecrawl']) {
      requests = nanos = 0;
      const graph =
        kind === 'baseline'
          ? await expand([seed], 30)
          : await expandResearch(
              [{ ...seed, id: 'arxiv:' + id, source: 'firecrawl-research' }],
              30,
              title,
            );
      const { results, links, failures, conflicts } = graph;
      const calls = requests,
        cost = nanos;
      requests = nanos = 0;
      const verified = await verify(results);
      const added = verified.filter((i) => !prior.includes(i));
      console.log(
        JSON.stringify({
          id,
          kind,
          calls,
          costNanos: cost,
          raw: links.length,
          unique: results.length,
          failures,
          conflicts: conflicts.length,
          verified,
          added: added.length,
          verificationCalls: requests,
          verificationNanos: nanos,
          directions: ['references', 'citations', 'similar'].map(
            (d) => links.filter((l) => l.direction === d).length,
          ),
        }),
      );
      prior = verified;
    }
  }
}
run().catch((cause: unknown) => {
  const e = cause instanceof Error ? cause : new Error('provider unavailable');
  console.error(
    'Trial stopped',
    e.name,
    /^(Firecrawl Research|OpenAlex HTTP|Invalid Firecrawl)/.test(e.message)
      ? e.message
      : 'provider unavailable',
  );
  process.exitCode = 1;
});
