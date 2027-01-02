import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from '../../config.ts';
import type { Chunk, ChunkMetadata, VectorQueryHit, VectorStoreProvider } from '../../types.ts';

// One row returned by the docs/sql/match_chunks.sql RPC function. source/
// source_id/chunk_index/metadata all come from the stored chunk's JSONB
// metadata column (see that file), not separate table columns.
interface MatchChunkRow {
  id: number | string;
  source: string | null;
  source_id: string | null;
  chunk_index: number | null;
  content: string;
  similarity: number;
  metadata: ChunkMetadata;
}

export class SupabaseVectorStoreProvider implements VectorStoreProvider {
  private client: SupabaseClient;
  private table: string;

  // Review round 1: an optional injected client lets
  // supabase.test.ts exercise query()'s argument-passing and row-mapping
  // against a fake `rpc()` without a live Supabase project, the same way
  // src/pipeline/index.ts's ingestText() takes an injectable
  // embedder/store. Every real caller (src/pipeline/providers/index.ts's
  // buildVectorStoreProvider()) omits it and still requires
  // SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY to be set.
  constructor(client?: SupabaseClient) {
    const url = config.SUPABASE_URL;
    const key = config.SUPABASE_SERVICE_ROLE_KEY;

    if (!url) throw new Error('SUPABASE_URL is not set');
    if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set');

    this.client = client ?? createClient(url, key);
    this.table = config.SUPABASE_TABLE || 'knowledge_chunks';
  }

  async isDuplicate(sourceId: string, mcpName: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('source_docs')
      .select('id')
      .eq('source_url', sourceId)
      .eq('mcp_name', mcpName)
      .limit(1);

    if (error || !Array.isArray(data))
      throw new Error('Supabase document lookup failed. No write attempted.');
    return data.length > 0;
  }

  async upsert(chunks: Chunk[], embeddings: number[][], mcpName: string): Promise<number> {
    if (chunks.length === 0) return 0;

    if (embeddings.length !== chunks.length) throw new Error('Missing chunk embeddings');
    const { error, data } = await this.client.rpc('ingest_library_document', {
      target_table: this.table,
      doc_key: chunks[0].metadata.sourceId,
      namespace: mcpName,
      chunks: chunks.map((chunk, i) => ({
        content: chunk.text,
        embedding: embeddings[i],
        metadata: chunk.metadata,
      })),
    });
    if (error || (data !== 0 && data !== chunks.length)) {
      throw new Error(
        `Supabase document transaction failed (${error?.code ?? 'unexpected result'}). Check docs/sql/ingest_library_document.sql and retry.`,
      );
    }
    return data;
  }

  // Task 12: corpus-as-cache. Calls the match_knowledge_chunks() function
  // (docs/sql/match_chunks.sql) rather than building the `<=>` ORDER BY
  // query inline, since PostgREST's .rpc() is the only way to run a
  // similarity search through supabase-js. min_similarity is left at 0
  // here (return the raw top-k); the caller (src/pipeline/corpusSearch.ts)
  // applies ALEXANDRIA_CORPUS_MIN_SIM itself.
  //
  // Review round 1 (Important 3): `filter.sources` is passed through
  // as-is, including an empty array - `??` only substitutes on null/
  // undefined, so `[]` reaches the RPC call unchanged. match_knowledge_
  // chunks() treats a NULL *and* an empty sources array as "no filter"
  // (see its cardinality(sources) = 0 check), so omitting `filter` and
  // passing `{ sources: [] }` behave identically: search the whole store.
  async query(
    embedding: number[],
    k: number,
    filter?: { sources?: string[] },
  ): Promise<VectorQueryHit[]> {
    const { data, error } = await this.client.rpc('match_knowledge_chunks', {
      query_embedding: embedding,
      match_count: k,
      min_similarity: 0,
      sources: filter?.sources ?? null,
    });

    if (error) throw new Error(`match_knowledge_chunks failed: ${error.message}`);

    return ((data ?? []) as MatchChunkRow[]).map((row) => ({
      id: String(row.id),
      source: row.source ?? row.metadata?.source ?? '',
      sourceId: row.source_id ?? row.metadata?.sourceId ?? '',
      chunkIndex: row.chunk_index ?? row.metadata?.chunkIndex ?? 0,
      text: row.content,
      similarity: row.similarity,
      metadata: row.metadata,
    }));
  }
}
