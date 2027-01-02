// No embeddings, router, synthesis, reads or paid adapters on the degraded path.
// Match exact, non-expired search cache keys before trying public metadata.
import { catalog, getAdapter } from '../sources/registry.ts';
import { bm25Candidates } from '../utils/catalogIndex.ts';
import { recordCache, researchMeter } from '../utils/researchBudget.ts';
import { cacheKey, searchCache } from '../utils/resultCache.ts';
import type { RunAskResult } from './libraryAsk.ts';

const publicCatalogs = new Set([
  'crossref',
  'arxiv',
  'gutenberg',
  'doaj',
  'openlibrary',
  'europepmc',
  'internetarchive',
]);
export async function freeSearch(
  query: string,
  limit = 5,
  maxSources = 2,
  exclude: string[] = [],
): Promise<RunAskResult> {
  const m = researchMeter.getStore();
  const entries = catalog()
    .filter((s) => !exclude.includes(s.name))
    .map((s) => ({ ...s, text: `${s.name}: ${s.description} (cluster ${s.cluster})` }));
  const sorted = bm25Candidates(query, entries, entries.length);
  const result: RunAskResult = {
    intent: query,
    routing: [],
    perSource: {},
    errors: [
      {
        source: 'budget',
        error:
          'Coverage reduced. Only available cache entries and free public search results are included.',
      },
    ],
    stage1: 'bm25',
    stage2: 'skipped',
  };
  for (const s of sorted) {
    if (result.routing.length >= maxSources) break;
    if (s.freshness === 'realtime') continue;
    const cached = searchCache.get(cacheKey(s.name, query, limit));
    if (!cached?.length) continue;
    recordCache('search');
    result.routing.push({ source: s.name, query, reason: 'Cached search result' });
    result.perSource[s.name] = cached;
  }
  if (result.routing.length || m?.exhausted) return result;
  let attempts = 0;
  for (const s of sorted) {
    if (!publicCatalogs.has(s.name)) continue;
    if (m?.exhausted || attempts >= Math.min(2, maxSources)) break;
    attempts++;
    try {
      const items = await getAdapter(s.name).search(query, limit);
      if (!items.length) continue;
      result.routing.push({ source: s.name, query, reason: 'Free metadata fallback' });
      result.perSource[s.name] = items;
      break;
    } catch {
      result.errors.push({ source: s.name, error: 'Free source unavailable' });
    }
  }
  return result;
}
