// A source is any name registered in src/sources/registry.ts. It was a
// closed union in v1; v2's registry is the source of truth for which names
// exist, so this widens to string and callers validate via getAdapter().
export type LibrarySource = string;

export interface LibraryResult {
  identifiers?: string[];
  doi?: string;
  withdrawn?: boolean;
  reporter?: string;
  id: string;
  source: LibrarySource;
  title: string;
  authors: string[];
  year?: number;
  language?: string;
  subjects?: string[];
  hasFullText: boolean;
  previewUrl?: string;
  downloadUrl?: string;
  description?: string;
  published?: string;
  url?: string;
  cluster?: string; // set by libraryAsk's fan-out from the source's registry.ts cluster
  // Task 12 (corpus-as-cache, src/pipeline/corpusSearch.ts): the chunk's
  // text, already in hand from a vector-store query. When set,
  // src/tools/libraryAnswer.ts's readTopSources() uses it directly instead
  // of calling the source adapter's read() - there is nothing to fetch.
  fullText?: string;
  license?: string;
  attribution?: string;
}

export interface Chunk {
  text: string;
  // Task 11 (brief 07): what actually gets embedded, when it differs from
  // `text`. chunkSemantic() prepends the source title and its nearest
  // markdown heading chain here to give the embedding model context a bare
  // 350-word chunk doesn't carry on its own; `text` stays the raw chunk so
  // storage/display/quality-scoring never show a reader a prefix they
  // didn't write. Absent (ALEXANDRIA_CHUNK_PREFIX=off, or nothing to
  // prepend) means embed `text` itself, same as before this field existed.
  embedText?: string;
  metadata: ChunkMetadata;
}

export interface ChunkMetadata {
  source: LibrarySource;
  sourceId: string;
  title: string;
  authors: string[];
  year?: number;
  language?: string;
  section?: string;
  chunkIndex: number;
  totalChunks: number;
  qualityScore: number;
  // Stamped by ingestText() from the source's ingestPolicy (see
  // src/sources/ingestPolicy.ts's ingestMetadata()) so provenance and any
  // retention deadline survive alongside the chunk in the vector store.
  license?: string;
  attribution?: string;
  expiresAt?: string;
  // Review round 1 (Important 1): stamped by ingestText() so a
  // corpus-as-cache citation (src/pipeline/corpusSearch.ts) has a real URL
  // and cluster instead of defaulting the citation grader's tier. `url` is
  // the best link ingestText had at read time (the adapter's ReadResult.
  // externalUrl, falling back to the source's registry homepage); `cluster`
  // is the source's registry cluster at ingest time. Both absent on a chunk
  // ingested before this field existed - corpusSearch.ts falls back to the
  // *current* registry entry for the chunk's source in that case.
  url?: string;
  cluster?: string;
}

export interface IndexPreview {
  sourceId: string;
  source: LibrarySource;
  title: string;
  totalChunks: number;
  droppedChunks: number;
  avgQualityScore: number;
  sampleChunks: Chunk[];
  estimatedTokens: number;
  // The source's ingest policy (src/sources/ingestPolicy.ts), so a caller
  // previewing an ingest can see up front whether library_ingest will
  // refuse it or stamp attribution/expiry. Set by the library_index tool
  // handler, not by indexText() itself (this is registry data, not
  // something the text-chunking pipeline knows about).
  ingestPolicy?: 'allowed' | 'attribution' | 'timeboxed' | 'forbidden';
}

export interface IngestResult {
  sourceId: string;
  source: LibrarySource;
  title: string;
  chunksWritten: number;
  chunksDropped: number;
  skippedDuplicate: boolean;
}

export interface ReadResult {
  title: string;
  authors: string[];
  year?: number;
  language?: string;
  text?: string;
  charCount?: number;
  truncated?: boolean;
  truncatedAt?: number;
  metadataOnly?: boolean;
  externalUrl?: string;
  note?: string;
  // Task 6: an adapter-provided DOI, read by library_read's handler
  // (src/index.ts) to drive the open-access fallback chain
  // (src/web/openAccess.ts) when metadataOnly is true and this field (or
  // one embedded in externalUrl) is present.
  doi?: string;
  // Page anchors into `text`, set only when the text came from a PDF
  // (src/web/pdf.ts via src/web/fetchTier.ts's 'pdf' tier). charStart/
  // charEnd are character offsets into the untruncated `text` (before
  // truncateText() slices it for the 200k-char cap), so they stay valid
  // even when `truncated` is true - a consumer just won't have the tail
  // pages' text.
  pages?: { page: number; charStart: number; charEnd: number }[];
  // Set instead of `text` when library_read's open-access fallback chain
  // could not produce any full text - never an empty `text` string.
  unavailable?: {
    reason: 'no_full_text' | 'paywalled' | 'not_found' | 'too_large' | 'blocked';
    triedTiers: string[];
  };
}

export interface EmbeddingProvider {
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

// One row returned by VectorStoreProvider.query(). `source`/`sourceId`/
// `chunkIndex` are read back out of the stored chunk's metadata (see
// ChunkMetadata above) rather than being separate columns, and `metadata`
// carries the full ChunkMetadata so a caller (src/pipeline/corpusSearch.ts)
// doesn't need a second lookup to get title/authors/year/etc.
export interface VectorQueryHit {
  id: string;
  source: LibrarySource;
  sourceId: string;
  chunkIndex: number;
  text: string;
  similarity: number;
  metadata: ChunkMetadata;
}

export interface VectorStoreProvider {
  refresh?(chunks: Chunk[], embedder: EmbeddingProvider, namespace: string): Promise<number>;
  upsert(chunks: Chunk[], embeddings: number[][], mcpName: string): Promise<number>;
  isDuplicate(sourceId: string, mcpName: string): Promise<boolean>;
  // Task 12: corpus-as-cache. Nearest-neighbor search over previously
  // ingested chunks, ranked by cosine similarity descending. `filter.
  // sources`, when given as a NON-EMPTY array, restricts to chunks whose
  // metadata.source is in the list. Omitting `filter`/`filter.sources`
  // entirely, and passing an EMPTY array, are equivalent - both mean
  // "search the whole store" (Review round 1, Important 3).
  query(embedding: number[], k: number, filter?: { sources?: string[] }): Promise<VectorQueryHit[]>;
}
