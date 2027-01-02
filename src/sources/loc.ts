import type { LibraryResult } from '../types.ts';
import { fetchJSON } from '../utils/http.ts';
import { locText } from './culturalReads.ts';
import { register } from './registry.ts';

const LOC = 'https://www.loc.gov';

interface LOCResult {
  id: string;
  title?: string;
  contributor?: string[];
  date?: string;
  subject?: string[];
  language?: string[];
  online_format?: string[];
  url?: string;
}

interface LOCResponse {
  results: LOCResult[];
}

export function normalizeLoc(data: LOCResponse, limit: number): LibraryResult[] {
  return (data.results ?? []).slice(0, limit).map((r) => ({
    id: r.id,
    source: 'loc' as const,
    title: String(r.title ?? r.id),
    authors: r.contributor ?? [],
    year: r.date ? parseInt(r.date, 10) : undefined,
    language: r.language?.[0],
    subjects: (r.subject ?? []).slice(0, 5),
    hasFullText: (r.online_format ?? []).some((f) => f.toLowerCase().includes('text')),
    previewUrl: r.url ?? `${LOC}/${r.id}`,
  }));
}

export async function locSearch(query: string, limit: number): Promise<LibraryResult[]> {
  const params = new URLSearchParams({
    q: query,
    fo: 'json',
    c: String(limit),
    fa: 'online-format:online text',
  });
  const data = await fetchJSON<LOCResponse>(`${LOC}/search/?${params.toString()}`, {}, 40000, 0);
  return normalizeLoc(data, limit);
}

register('loc', {
  // Repeated weekly regressions and isolated recheck on 2026-12-30 (request timeout).
  // Keep registered for explicit requests and recovery checks.
  hidden: true,
  description:
    'Library of Congress — US history, maps, newspapers, manuscripts. Metadata by default. Read a pre-1930 newspaper page by its /service/ndnp/ ALTO XML segment.',
  supportsIngest: false,
  ingestPolicy: 'forbidden',
  kind: 'rest',
  cluster: 'archives',
  freshness: 'daily',
  homepage: 'https://www.loc.gov',
  verifiedAt: '2026-09-01',
  timeoutMs: 45000,
  pacing: { minIntervalMs: 3100 }, // loc.gov's stated limit is ~20 req/min
  search: locSearch,
  async read(id) {
    const page = await locText(id).catch(() => undefined);
    if (page) return page;
    return {
      title: id,
      authors: [],
      metadataOnly: true,
      externalUrl: id.startsWith('http') ? id : `${LOC}/${id}`,
      note: 'LOC is a discovery source. Visit externalUrl for full content access.',
    };
  },
});
