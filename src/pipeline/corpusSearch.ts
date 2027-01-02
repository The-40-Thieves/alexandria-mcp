import { existsSync } from 'node:fs';
import { config } from '../config.ts';
import type { IngestPolicy } from '../sources/ingestPolicy.ts';
import { listSources } from '../sources/registry.ts';
import type { LibraryResult, VectorStoreProvider } from '../types.ts';
import { requestContext } from '../utils/http.ts';
import { embed, hasEmbeddingsConfigured } from '../utils/providers.ts';
import { buildVectorStoreProvider, localStore, resolveConfig } from './providers/index.ts';
import { corpusPath, embedLocal } from './providers/local.ts';
import { fusePassages } from './textSearch.ts';

// How many nearest-neighbor chunks to pull from the store before similarity
// and freshness filtering. Generous relative to library_answer's own
// resultsPerSource default (5) since most candidates get filtered out by
// ALEXANDRIA_CORPUS_MIN_SIM.
const CANDIDATE_POOL = 20;

export interface CorpusSearchProviders {
  embed?: (texts: string[]) => Promise<number[][]>;
  store?: VectorStoreProvider;
}

interface CacheableSourceInfo {
  homepage?: string;
  cluster?: string;
  // Final wave (E3): carried so every returned hit can be re-checked
  // against the policy, not just filtered by the query.
  ingestPolicy: IngestPolicy;
}

// A source is only ever served from the cache when its registry freshness
// is "static" or "daily" - "realtime" clusters (news, markets, ...) must
// never answer from a chunk that could already be stale by the time this
// query runs. Read fresh on every call rather than cached at module load,
// same reasoning src/sources/registry.ts's own listSources() callers use.
//
// Final wave (E3): a source whose ingestPolicy is 'forbidden' is excluded
// here too, so it never even enters the query filter. This filtered on
// freshness alone, and freshness has nothing to do with whether a source's
// terms allow storing its text: trove is registered daily AND forbidden,
// so a pre-policy or externally inserted trove chunk in the vector store
// was returned, embedded into answers, and cited. library_ingest refuses
// to WRITE such a chunk; the read path has to refuse to serve one.
//
// Carries homepage/cluster too: Review round 1 (Important 1)'s fallback
// for a chunk ingested before ChunkMetadata.url/cluster existed uses the
// *current* registry entry for the chunk's source, and this is already
// the one pass over listSources() that has it in hand.
export function cacheableSources(): Map<string, CacheableSourceInfo> {
  const sources = new Map<string, CacheableSourceInfo>();
  for (const s of listSources()) {
    const policy = s.ingestPolicy ?? 'allowed';
    if (policy === 'forbidden') continue;
    if (s.freshness === 'static' || s.freshness === 'daily') {
      sources.set(s.name, { homepage: s.homepage, cluster: s.cluster, ingestPolicy: policy });
    }
  }
  return sources;
}

// Review round 1 (Important 2): a timeboxed ingest policy stamps
// metadata.expiresAt on every chunk it writes (src/sources/ingestPolicy.ts's
// ingestMetadata()); the read path must honor that retention deadline too,
// or an expired chunk keeps answering queries after it was meant to expire.
//
// Final wave (E3): for a TIMEBOXED source the deadline is now required,
// not merely honored when present. A missing or unparseable expiresAt used
// to mean "never expires", which is the exact opposite of what a retention
// window means - and it is the shape a chunk written before the policy
// existed, or inserted by something other than library_ingest, actually
// has. Fails closed: no valid future deadline, no serve.
export function isServable(policy: IngestPolicy, expiresAt: string | undefined): boolean {
  const deadline = expiresAt === undefined ? Number.NaN : Date.parse(expiresAt);
  if (policy === 'timeboxed') return Number.isFinite(deadline) && deadline > Date.now();
  if (policy === 'forbidden') return false;
  return !Number.isFinite(deadline) || deadline > Date.now();
}

// Composite id encodes the chunk's original source/sourceId/chunkIndex for
// display/debugging; the LibraryResult's own `source` field below is always
// the literal 'corpus', which is deliberately never a registered adapter -
// library_answer's readTopSources() must use `fullText` directly instead of
// ever calling getAdapter('corpus').read().
function buildId(source: string, sourceId: string, chunkIndex: number): string {
  return `${source}:${sourceId}:${chunkIndex}`;
}

export async function corpusSearch(
  query: string,
  providers: CorpusSearchProviders = {},
): Promise<LibraryResult[]> {
  const { vectorStore, embedding } = resolveConfig();
  if (
    (config.TRANSPORT === 'http' || requestContext.getStore()?.publicHttp) &&
    vectorStore !== 'supabase'
  )
    return [];
  const allowed = cacheableSources();
  if (!allowed.size) return [];

  let store: VectorStoreProvider;
  let queryVector: number[];
  if (vectorStore === 'sqlite') {
    // Never create a database or download model weights for an empty library.
    if (!existsSync(corpusPath())) return [];
    const sqlite = await localStore();
    if (sqlite.isEmpty()) return [];
    store = sqlite;
  } else {
    if (vectorStore === 'supabase' && !config.SUPABASE_URL) return [];
    if (embedding === 'openai' && !providers.embed && !hasEmbeddingsConfigured()) return [];
    store = providers.store ?? (await buildVectorStoreProvider(vectorStore));
  }
  if (embedding === 'local') [queryVector] = await embedLocal([query], 'query');
  else [queryVector] = await (providers.embed ?? embed)([query]);
  const hits = await store.query(queryVector, CANDIDATE_POOL, { sources: [...allowed.keys()] });

  const minSim = config.ALEXANDRIA_CORPUS_MIN_SIM ?? (embedding === 'local' ? 0.6 : 0.92);
  const dense = hits.filter((h) => {
    if (h.similarity < minSim) return false;
    // Final wave (E3): the policy is re-checked on every returned hit,
    // not trusted to the query filter. A provider that ignores or
    // mis-applies the `sources` filter (or a future one that does its
    // own thing) must not be the only thing standing between a
    // forbidden chunk and an answer.
    const info = allowed.get(h.source);
    if (!info) return false;
    return isServable(info.ingestPolicy, h.metadata.expiresAt);
  });
  let ranked: ReturnType<typeof fusePassages> = dense;
  if (vectorStore === 'sqlite' && config.ALEXANDRIA_SQLITE_SEARCH === 'hybrid') {
    const words = (await localStore())
      .lexical(query, CANDIDATE_POOL, [...allowed.keys()])
      .filter((h) => {
        const info = allowed.get(h.source);
        return !!info && isServable(info.ingestPolicy, h.metadata.expiresAt);
      });
    ranked = fusePassages(dense, words, CANDIDATE_POOL);
  }
  return ranked.map((h) => {
    const registryInfo = allowed.get(h.source);
    return {
      id: buildId(h.source, h.sourceId, h.chunkIndex),
      source: 'corpus',
      title: h.metadata.title || h.source,
      authors: h.metadata.authors ?? [],
      year: h.metadata.year,
      language: h.metadata.language,
      hasFullText: true,
      fullText: h.text,
      // Review round 1 (Important 1): fall back to the current registry
      // entry for a chunk ingested before url/cluster were stamped, so a
      // pre-existing corpus row still cites and grades correctly.
      ...(h.metadata.attribution ? { attribution: h.metadata.attribution } : {}),
      ...(h.metadata.license ? { license: h.metadata.license } : {}),
      url: h.metadata.url ?? registryInfo?.homepage,
      cluster: h.metadata.cluster ?? registryInfo?.cluster,
    };
  });
}

// Test-only indirection: src/tools/libraryAnswer.ts calls
// corpusSearchRef.search(query) rather than the corpusSearch export
// directly, so a test can swap in a fake without a live Supabase project
// or embeddings key. Same pattern as src/web/fetchTier.ts's dnsResolver.
export const corpusSearchRef: { search: typeof corpusSearch } = { search: corpusSearch };
