import { createHash } from 'node:crypto';
import { config } from '../../config.ts';
import type { EmbeddingProvider, VectorStoreProvider } from '../../types.ts';
import { requestContext } from '../../utils/http.ts';
import { embedWorkers, roleConfig, workersModel } from '../../utils/providers.ts';
import { corpusPath, DIMENSIONS, embedLocal, LOCAL_INDEX_ID } from './local.ts';
import type { SqliteVectorStore } from './sqlite.ts';

export type { EmbeddingProvider, VectorStoreProvider };

type ProviderConfig = {
  embedding: 'local' | 'openai' | 'workers-ai';
  vectorStore: 'sqlite' | 'postgres' | 'supabase';
};

export function resolveConfig(): ProviderConfig {
  const { EMBEDDING_PROVIDER, VECTOR_STORE_PROVIDER, TRANSPORT, SUPABASE_URL } = config;
  const vectorStore =
    VECTOR_STORE_PROVIDER ??
    (TRANSPORT === 'http' || (SUPABASE_URL && EMBEDDING_PROVIDER !== 'local')
      ? 'supabase'
      : 'sqlite');
  const embedding = EMBEDDING_PROVIDER ?? (vectorStore === 'supabase' ? 'openai' : 'local');
  if (vectorStore === 'supabase' && embedding !== 'openai')
    throw new Error(
      'Incompatible providers. Legacy Supabase requires openai. Use postgres for local embeddings.',
    );
  return { embedding, vectorStore };
}

export function indexProfile() {
  if (resolveConfig().embedding === 'local') return { model: LOCAL_INDEX_ID, width: DIMENSIONS };
  const role = roleConfig('embeddings');
  const revision = config.ALEXANDRIA_EMBEDDING_REVISION;
  if (!revision)
    throw new Error(
      'Pin ALEXANDRIA_EMBEDDING_REVISION before using a hosted embedding model with a private index.',
    );
  if (resolveConfig().embedding === 'workers-ai')
    return { model: `${workersModel}@${revision}:f32:768`, width: 768 };
  const deployment = createHash('sha256')
    .update(JSON.stringify([role.baseURL, role.model, revision]))
    .digest('hex');
  return { model: `hosted:${deployment}:f32:1536`, width: 1536 };
}

function requirePrivateTransport() {
  if (config.TRANSPORT !== 'stdio' || requestContext.getStore()?.publicHttp)
    throw new Error('Private library storage requires stdio.');
}

export async function buildEmbeddingProvider(
  name: ProviderConfig['embedding'],
): Promise<EmbeddingProvider> {
  if (name === 'workers-ai') return { dimensions: 768, embed: embedWorkers };
  if (name === 'local')
    return { dimensions: DIMENSIONS, embed: (texts) => embedLocal(texts, 'document') };
  const { OpenAIEmbeddingProvider } = await import('./openai.ts');
  return new OpenAIEmbeddingProvider();
}

let cached: { file: string; model: string; store: SqliteVectorStore } | undefined;

export function closeLocalStore(): void {
  cached?.store.close();
  cached = undefined;
}

export async function localStore(): Promise<SqliteVectorStore> {
  requirePrivateTransport();
  const profile = indexProfile();
  const file = corpusPath();
  const { SqliteVectorStore } = await import('./sqlite.ts');
  if (cached?.file !== file || cached.model !== profile.model) {
    const store = new SqliteVectorStore(file, profile);
    cached?.store.close();
    cached = { file, store, model: profile.model };
  }
  return cached.store;
}

export async function buildVectorStoreProvider(
  name: ProviderConfig['vectorStore'],
): Promise<VectorStoreProvider> {
  if (name === 'sqlite') return localStore();
  if (name === 'postgres') {
    requirePrivateTransport();
    const { ALEXANDRIA_DATABASE_URL: url, ALEXANDRIA_LIBRARY: library } = config;
    if (!url || !library)
      throw new Error('Set ALEXANDRIA_DATABASE_URL and ALEXANDRIA_LIBRARY for postgres.');
    const { PostgresVectorStore } = await import('./postgres.ts');
    return new PostgresVectorStore(url, library, indexProfile());
  }
  const { SupabaseVectorStoreProvider } = await import('./supabase.ts');
  return new SupabaseVectorStoreProvider();
}
