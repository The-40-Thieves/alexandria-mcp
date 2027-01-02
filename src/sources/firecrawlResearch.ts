import { z } from 'zod';
import { requireLocalResearch } from '../tools/researchMemory.ts';
import type { LibraryResult, ReadResult } from '../types.ts';
import { fetchWithRetry } from '../utils/http.ts';
import { rateLimited } from '../utils/rateLimit.ts';
import { readCappedText } from '../web/fetchTier.ts';
import { register, truncateText } from './registry.ts';

const endpoint = 'https://api.firecrawl.dev/v2/search/research/papers';
const source = 'firecrawl-research';
const paper = z.object({
  paperId: z.string().regex(/^\d{1,20}$/),
  title: z.string().trim().min(1),
  ids: z.record(z.string(), z.array(z.string())).optional(),
  authors: z.union([z.string(), z.array(z.string())]).optional(),
  createdDate: z.string().optional(),
  abstract: z.string().optional(),
  primaryId: z.string().optional(),
});
type Paper = z.infer<typeof paper>;
const searchSchema = z.object({ success: z.literal(true), results: z.array(paper) });
const readSchema = z.object({
  success: z.literal(true),
  paper,
  paperId: z.string().optional(),
  query: z.string().optional(),
  passages: z.array(z.object({ text: z.string() })).optional(),
});

function sourceUrl(id: string) {
  if (
    /^arxiv:(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7}|[a-z-]+\.[a-z-]+\/\d{7})$/i.test(
      id.replace(/v\d+$/i, ''),
    )
  )
    return 'https://arxiv.org/abs/' + id.slice(6);
  if (/^pmid:\d{1,10}$/i.test(id)) return 'https://pubmed.ncbi.nlm.nih.gov/' + id.slice(5) + '/';
  if (/^pmcid:PMC\d{1,12}$/i.test(id))
    return 'https://pmc.ncbi.nlm.nih.gov/articles/' + id.slice(6) + '/';
  if (
    /^doi:10\.\d{4,9}\/\S+$/i.test(id) &&
    !/[\\?#]/.test(id) &&
    !id.split('/').some((p) => p === '.' || p === '..')
  )
    return 'https://doi.org/' + id.slice(4).split('/').map(encodeURIComponent).join('/');
  return undefined;
}
function ids(p: Paper) {
  return Object.entries(p.ids ?? {}).flatMap(([key, values]) =>
    values.map((value) => key + ':' + value),
  );
}
function metadata(p: Paper) {
  const authors = typeof p.authors === 'string' ? p.authors.split(/,\s*/) : (p.authors ?? []);
  const year = p.createdDate?.match(/^\d{4}/)?.[0];
  return {
    title: p.title.slice(0, 512),
    authors: authors.slice(0, 50),
    ...(year ? { year: Number(year) } : {}),
  };
}

async function request(id: string, params: URLSearchParams, similar = false) {
  requireLocalResearch();
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  if (!key) throw Error('Firecrawl Research requires FIRECRAWL_API_KEY on local stdio.');
  const url = new URL(
    id ? endpoint + '/' + encodeURIComponent(id) + (similar ? '/similar' : '') : endpoint,
  );
  url.search = params.toString();
  const r = await fetchWithRetry(
    url.href,
    { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, redirect: 'error' },
    12000,
    0,
  );
  if (!r.ok) {
    await r.body?.cancel();
    if (r.status === 429) throw Error('Firecrawl Research quota exceeded (HTTP 429).');
    if (r.status === 401 || r.status === 403)
      throw Error('Firecrawl Research access denied. Check FIRECRAWL_API_KEY.');
    throw Error('Firecrawl Research HTTP ' + r.status);
  }
  const text = await readCappedText(r, endpoint, 'firecrawl-research');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw Error('Invalid Firecrawl Research response.');
  }
}

async function search(query: string, limit: number): Promise<LibraryResult[]> {
  const k = Math.min(20, Math.max(1, limit));
  return mapPapers(await request('', new URLSearchParams({ query, k: String(k) })), k);
}
export async function neighbors(
  id: string,
  intent: string,
  mode: 'references' | 'citers' | 'similar',
  limit: number,
) {
  if (!sourceUrl(id) || id.length > 300 || !intent.trim()) throw Error('Invalid paper expansion');
  const k = Math.max(1, Math.min(limit, 10));
  const params = new URLSearchParams({ intent, mode, k: String(k) });
  requireLocalResearch();
  return rateLimited(source, 650, async () => mapPapers(await request(id, params, true), k));
}
function mapPapers(raw: unknown, k: number): LibraryResult[] {
  const parsed = searchSchema.safeParse(raw);
  if (!parsed.success) throw Error('Invalid Firecrawl Research search results.');
  return parsed.data.results
    .flatMap((p): LibraryResult[] => {
      const aliases = ids(p);
      const id = p.primaryId ?? aliases.find((alias) => sourceUrl(alias));
      if (!id || (aliases.length && !aliases.some((a) => a.toLowerCase() === id.toLowerCase())))
        return [];
      const url = sourceUrl(id);
      if (!url) return [];
      const doi = aliases.find((a) => a.startsWith('doi:') && sourceUrl(a))?.slice(4);
      return [
        {
          ...metadata(p),
          id,
          identifiers: [...aliases, 'firecrawl:' + p.paperId],
          source,
          url,
          previewUrl: url,
          hasFullText: false,
          description: p.abstract?.slice(0, 600),
          ...(doi ? { doi } : {}),
        },
      ];
    })
    .slice(0, k);
}

async function read(id: string, question?: string): Promise<ReadResult> {
  if (id.length > 300 || (!sourceUrl(id) && !/^\d{1,20}$/.test(id)))
    throw Error('Expected a Firecrawl paper ID or arxiv:, pmid:, pmcid: or doi: identifier.');
  const params = new URLSearchParams();
  if (question !== undefined) {
    if (!question.trim() || question.length > 500)
      throw Error('A passage question must be 1–500 characters.');
    params.set('query', question);
    params.set('k', '3');
  }
  const parsed = readSchema.safeParse(await request(id, params));
  if (!parsed.success) throw Error('Missing or invalid Firecrawl Research record.');
  const { paper: p, paperId, query, passages } = parsed.data;
  const aliases = ids(p);
  if (
    (p.paperId !== id && !aliases.some((a) => a.toLowerCase() === id.toLowerCase())) ||
    (paperId !== undefined && paperId !== p.paperId) ||
    (query !== undefined && query !== question)
  )
    throw Error('Firecrawl Research identity mismatch.');
  const externalUrl = sourceUrl(id) ?? aliases.map(sourceUrl).find(Boolean);
  if (!externalUrl) throw Error('Missing external paper identifier.');
  const base = { ...metadata(p), externalUrl };
  const parts = question
    ? passages
        ?.slice(0, 3)
        .map((x) => x.text.trim().slice(0, 4000))
        .filter(Boolean)
    : undefined;
  if (!parts?.length)
    return {
      ...base,
      metadataOnly: true,
      note:
        (question ? 'No matching passages. ' : '') +
        'Firecrawl Research · ' +
        id +
        ' · ' +
        (p.abstract ?? '').slice(0, 1200),
    };
  return {
    ...base,
    ...truncateText(parts.join('\n\n---\n\n')),
    note:
      'Firecrawl Research · ' +
      id +
      ' · Unverified excerpts without page offsets. Check the source before citation.',
  };
}

register(source, {
  description:
    'Private stdio only. Search public papers or quote a title. Read a stable identifier with an optional question for up to three unverified excerpts.',
  kind: 'rest',
  cluster: 'academic',
  freshness: 'realtime',
  hidden: true,
  auth: { type: 'bearer', env: 'FIRECRAWL_API_KEY' },
  pacing: { minIntervalMs: 650 },
  supportsIngest: false,
  ingestPolicy: 'forbidden',
  search,
  read,
});
