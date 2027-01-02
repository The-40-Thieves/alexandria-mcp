import { createHash } from 'node:crypto';
import { requireLocalResearch } from '../tools/researchMemory.ts';
import type { LibraryResult, ReadResult } from '../types.ts';
import { fetchOpenWeb } from '../web/fetchTier.ts';
import { canonical, rankWeb } from '../web/nativeCore.ts';
import { getAdapter, register, truncateText } from './registry.ts';

export function webEngine() {
  const selection = process.env.ALEXANDRIA_WEB_SEARCH ?? 'searxng';
  if (selection !== 'searxng' && selection !== 'exa') throw Error('Unknown web search provider');
  if (selection === 'searxng' && !process.env.SEARXNG_URL)
    throw Error('Configure SEARXNG_URL first');
  return selection;
}
export function publicResults(raw: string, limit: number) {
  const rows: LibraryResult[] = [];
  for (const block of raw.split(/\r?\n---\r?\n/)) {
    const match = block.trim().match(/^Title: ([^\r\n]+)\r?\nURL: (https?:\/\/\S+)/);
    if (!match) continue;
    try {
      const url = canonical(match[2]);
      rows.push({
        id: url,
        url,
        source: 'exa',
        title: match[1].slice(0, 512),
        authors: [],
        hasFullText: false,
      });
    } catch {
      continue;
    }
    if (rows.length >= limit) break;
  }
  return rows;
}
export const sourceObjective =
  'Prioritize original publications, official catalog records and primary sources for this query. Return the direct source URL, title and relevant evidence rather than duplicates or commentary.';

// Use the catalog objective only for an explicit, unambiguous request.
// Keep the provider query intact, including quoted titles and site restrictions.
export function exaObjective(query: string) {
  if (
    /\b(?:not|except|exclude|excluding|avoid|without)\b|(?:^|\s)-(?:site:|arxiv|gutenberg)/i.test(
      query,
    )
  )
    return sourceObjective;
  const paper = /\barxiv\b/i.test(query);
  const book = /\bgutenberg\b/i.test(query);
  if (paper === book) return sourceObjective;
  const request = paper
    ? /(?:^arxiv\s*[:-]|\bsite:(?:www\.)?arxiv\.org\b|\b(?:on|from|in|via|search)\s+arxiv\b|\barxiv (?:paper|preprint|abstract)\b)/i
    : /(?:^project gutenberg\s*[:-]|\bsite:(?:www\.)?gutenberg\.org\b|\b(?:on|from|in|via|search)\s+project gutenberg\b|\bproject gutenberg (?:book|ebook|edition)\b)/i;
  if (!request.test(query.trim())) return sourceObjective;
  return (
    'Find the exact original ' +
    (book ? 'Project Gutenberg book catalog entry' : 'arXiv paper abstract page') +
    ' for this title. Prefer its canonical landing page over commentary, mirrors or other editions.'
  );
}

export async function searchExa(query: string, take: number, objective = exaObjective(query)) {
  const { pool } = await import('../utils/mcpClientPool.ts');
  const key = process.env.EXA_API_KEY?.trim();
  const result = await pool.call(
    {
      name: key ? 'exa' : 'exa-public',
      url: 'https://mcp.exa.ai/mcp',
      timeoutMs: 15000,
      ...(key ? { headers: { 'x-api-key': key } } : {}),
    },
    'web_search_exa',
    { query, numResults: take, objective },
  );
  return { rows: publicResults(result.text, take), costUsd: result.costUsd };
}

export async function webCandidates(query: string, limit: number) {
  if (webEngine() === 'searxng')
    return getAdapter('searxng').search(query, Math.min(40, limit * 2));
  return (await searchExa(query, Math.min(10, limit * 2))).rows;
}
export function pageReader(fetchPage = fetchOpenWeb, now = Date.now) {
  const pages = new Map<string, { until: number; page: ReadResult }>();
  const active = new Map<string, Promise<ReadResult>>();
  async function load(url: string): Promise<ReadResult> {
    const page = await fetchPage(url);
    if (!page.text.trim()) throw Error('No readable text');
    const result = {
      title: page.title,
      authors: [],
      externalUrl: canonical(page.url),
      ...truncateText(page.text),
      note: 'Untrusted web passage · ' + page.via + ' · ' + new Date(now()).toISOString(),
    };
    if (pages.size >= 20) pages.delete(pages.keys().next().value ?? '');
    pages.set(url, { until: now() + 60000, page: result });
    return result;
  }
  return async (id: string) => {
    const url = canonical(id);
    const cached = pages.get(url);
    if (cached && cached.until > now()) return structuredClone(cached.page);
    pages.delete(url);
    let pending = active.get(url);
    if (!pending) {
      pending = load(url).finally(() => active.delete(url));
      active.set(url, pending);
    }
    return structuredClone(await pending);
  };
}
const cachedRead = pageReader();
function enabled() {
  requireLocalResearch();
  if (process.env.ALEXANDRIA_OPEN_WEB !== '1')
    throw Error('Set ALEXANDRIA_OPEN_WEB=1 on private stdio to use web search.');
}
export async function webRead(id: string) {
  enabled();
  return cachedRead(id);
}

// Fetch only the ranked public candidates. Probe up to two extra URLs if the first reads fail or duplicate.
export async function crawlRanked(
  query: string,
  rows: LibraryResult[],
  limit: number,
  read = webRead,
  now = Date.now,
) {
  const ranked = rankWeb(query, rows);
  const seen = new Set<string>();
  const urls = new Set<string>();
  const verified: LibraryResult[] = [],
    metadata: LibraryResult[] = [];
  const started = now();
  for (const [i, item] of ranked.entries()) {
    if (verified.length >= Math.min(2, limit) || i >= 4 || now() - started > 20000) {
      metadata.push({ ...item, hasFullText: false });
      continue;
    }
    try {
      const page = await read(item.id);
      if (!page.text?.trim()) throw Error('Empty web response');
      const url = canonical(page.externalUrl ?? item.id);
      const hash = createHash('sha256')
        .update(page.text.trim().toLowerCase().replace(/\s+/g, ' '))
        .digest('hex');
      if (seen.has(hash) || urls.has(url)) continue;
      seen.add(hash);
      urls.add(url);
      verified.push({
        ...item,
        url,
        fullText: page.text,
        title: page.title || item.title,
        hasFullText: true,
      });
    } catch {
      metadata.push({ ...item, hasFullText: false });
    }
  }
  return [...verified, ...metadata.filter((r) => !urls.has(r.id))].slice(0, limit);
}
register('openweb', {
  description:
    'Opt-in public web via SearXNG or explicitly selected public Exa, native ranking, bounded reading and source links.',
  kind: 'rest',
  cluster: 'web',
  freshness: 'realtime',
  hidden: true,
  supportsIngest: false,
  ingestPolicy: 'forbidden',
  timeoutMs: 45000,
  optionalEnv: ['EXA_API_KEY', 'SEARXNG_URL', 'ALEXANDRIA_OPEN_WEB', 'ALEXANDRIA_WEB_SEARCH'],
  async search(query, limit) {
    enabled();
    const rows = await webCandidates(query, limit);
    return crawlRanked(query, rows, limit);
  },
  read: webRead,
});
