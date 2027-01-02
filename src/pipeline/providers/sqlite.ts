import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { load } from 'sqlite-vec';
import type {
  Chunk,
  ChunkMetadata,
  EmbeddingProvider,
  VectorQueryHit,
  VectorStoreProvider,
} from '../../types.ts';
import { SECURE_DIR_MODE, secureSqliteFile } from '../../utils/fileMode.ts';
import { enableTextIndexes, wordSearch } from '../textSearch.ts';
import { DIMENSIONS, LOCAL_INDEX_ID } from './local.ts';

// The database profile already pins model, revision and width.
function inputHash(chunk: Chunk) {
  return createHash('sha256')
    .update('chunk-v1\0')
    .update(chunk.embedText ?? chunk.text)
    .digest('hex');
}

function vector(values: number[] | undefined, width: number): Float32Array {
  if (!values || values.length !== width || !values.every(Number.isFinite))
    throw Error(`Expected ${width} finite local embedding values`);
  // Array.every skips holes. Validate again after converting to sqlite-vec's float32 format.
  const result = new Float32Array(values);
  if (!result.every(Number.isFinite)) {
    throw new Error(`Expected ${width} finite local embedding values`);
  }
  return result;
}

export class SqliteVectorStore implements VectorStoreProvider {
  private readonly db: DatabaseSync;

  private readonly width: number;
  constructor(
    file: string,
    profile: { model: string; width: number } = { model: LOCAL_INDEX_ID, width: DIMENSIONS },
  ) {
    if (![768, 1536].includes(profile.width)) throw new Error('Invalid embedding dimensions');
    this.width = profile.width;
    mkdirSync(dirname(file), { recursive: true, mode: SECURE_DIR_MODE });
    const db = new DatabaseSync(file, { allowExtension: true });
    this.db = db;
    try {
      secureSqliteFile(file);
      load(db);
      db.enableLoadExtension(false);
      db.exec(`PRAGMA busy_timeout=5000;
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS corpus_config (id INTEGER PRIMARY KEY CHECK(id=1), model TEXT NOT NULL);`);
      db.prepare('INSERT OR IGNORE INTO corpus_config VALUES(1,?)').run(profile.model);
      if (db.prepare('SELECT model FROM corpus_config WHERE id=1').get()?.model !== profile.model) {
        throw new Error(
          'Incompatible local corpus model or dimensions. Choose a new ALEXANDRIA_LOCAL_DIR and re-ingest your sources.',
        );
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS chunks (
          id INTEGER PRIMARY KEY, namespace TEXT NOT NULL, doc TEXT NOT NULL,
          ordinal INTEGER NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL, expires INTEGER,
          UNIQUE(namespace,doc,ordinal)
        );
        CREATE TABLE IF NOT EXISTS embedding_inputs(id INTEGER PRIMARY KEY, hash TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS drop_input AFTER DELETE ON chunks
        BEGIN DELETE FROM embedding_inputs WHERE id=old.id; END;
        CREATE INDEX IF NOT EXISTS chunk_expiry ON chunks(expires) WHERE expires IS NOT NULL;
        CREATE VIRTUAL TABLE IF NOT EXISTS vectors USING vec0(
          embedding float[${this.width}] distance_metric=cosine, source text
        );
        CREATE TRIGGER IF NOT EXISTS drop_vector AFTER DELETE ON chunks
        BEGIN DELETE FROM vectors WHERE rowid=old.id; END;
      `);
      secureSqliteFile(file);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  private purgeExpired(): void {
    this.db.prepare('DELETE FROM chunks WHERE expires <= ?').run(Date.now());
  }

  isEmpty(): boolean {
    this.purgeExpired();
    return !this.db.prepare('SELECT 1 FROM chunks LIMIT 1').get();
  }

  private contains(sourceId: string, mcpName: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM chunks WHERE namespace=? AND doc=? LIMIT 1')
      .get(mcpName, sourceId);
  }

  async isDuplicate(sourceId: string, mcpName: string): Promise<boolean> {
    this.purgeExpired();
    return this.contains(sourceId, mcpName);
  }

  // Compare the complete old snapshot under the writer lock after inference.
  // A pre-upgrade row without an input digest must be embedded once.
  async refresh(chunks: Chunk[], embedder: EmbeddingProvider, namespace: string): Promise<number> {
    if (!chunks.length) return 0;
    const doc = chunks[0].metadata.sourceId;
    this.purgeExpired();
    const snapshot = () =>
      this.db
        .prepare(`
      SELECT c.id,c.body,c.metadata,c.expires,k.hash FROM chunks c
      LEFT JOIN embedding_inputs k ON k.id=c.id
      WHERE c.namespace=? AND c.doc=? ORDER BY c.ordinal`)
        .all(namespace, doc);
    const before = snapshot();
    const inputs = chunks.map((chunk) => ({ chunk, hash: inputHash(chunk) }));
    if (
      before.length === chunks.length &&
      inputs.every(({ chunk, hash }, i) => {
        const row = before.at(i);
        return (
          row?.hash === hash &&
          row.body === chunk.text &&
          row.metadata === JSON.stringify(chunk.metadata)
        );
      })
    )
      return 0;

    const prior = new Map(before.map((row) => [row.hash, row.id]));
    const missing = new Map<string, string>();
    for (const { chunk, hash } of inputs)
      if (!prior.has(hash)) missing.set(hash, chunk.embedText ?? chunk.text);
    const fresh = missing.size ? await embedder.embed([...missing.values()]) : [];
    if (fresh.length !== missing.size) throw Error('Missing refreshed embeddings');
    const vectors = new Map(
      [...missing.keys()].map((key, i) => [key, vector(fresh.at(i), this.width)]),
    );
    return this.write(chunks, namespace, () => {
      if (JSON.stringify(before) !== JSON.stringify(snapshot()))
        throw Error('Document changed during refresh. Retry with a fresh read.');
      const read = this.db.prepare('SELECT embedding FROM vectors WHERE rowid=?');
      for (const { hash: key } of inputs) {
        if (vectors.has(key)) continue;
        const id = prior.get(key);
        if (typeof id !== 'number') throw Error('Missing prior chunk');
        const bytes = read.get(id)?.embedding;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength !== this.width * 4)
          throw Error('Missing prior embedding');
        vectors.set(key, new Float32Array(bytes.slice().buffer));
      }
      this.db.prepare('DELETE FROM chunks WHERE namespace=? AND doc=?').run(namespace, doc);
      return inputs.map(({ hash: key }) => {
        const value = vectors.get(key);
        if (!value) throw Error('Missing refreshed vector');
        return value;
      });
    });
  }

  async upsert(chunks: Chunk[], embeddings: number[][], mcpName: string): Promise<number> {
    if (chunks.length !== embeddings.length) throw new Error('Missing local embeddings');
    if (!chunks.length) return 0;
    return this.write(chunks, mcpName, () =>
      this.contains(chunks[0].metadata.sourceId, mcpName)
        ? null
        : embeddings.map((v) => vector(v, this.width)),
    );
  }

  private write(chunks: Chunk[], mcpName: string, prepare: () => Float32Array[] | null): number {
    const { sourceId, source } = chunks[0].metadata;
    const db = this.db;
    // Serialize the final duplicate check with the write, after the slow inference step.
    db.exec('BEGIN IMMEDIATE');
    try {
      this.purgeExpired();
      const embeddings = prepare();
      if (!embeddings) {
        db.exec('COMMIT');
        return 0;
      }
      const insert = db.prepare(
        'INSERT INTO chunks(namespace, doc, ordinal, body, metadata, expires) VALUES (?,?,?,?,?,?)',
      );
      const inputs = db.prepare('INSERT INTO embedding_inputs(id,hash) VALUES (?,?)');
      const index = db.prepare('INSERT INTO vectors(rowid,embedding,source) VALUES (?,?,?)');
      for (const [i, chunk] of chunks.entries()) {
        const meta = chunk.metadata;
        if (meta.sourceId !== sourceId || meta.source !== source)
          throw new Error('Expected one document per local ingest');
        const expiry = meta.expiresAt === undefined ? null : Date.parse(meta.expiresAt);
        if (expiry !== null && !(expiry > Date.now()))
          throw new Error('Invalid or expired retention deadline');
        const row = insert.run(
          mcpName,
          sourceId,
          meta.chunkIndex,
          chunk.text,
          JSON.stringify(meta),
          expiry,
        );
        inputs.run(row.lastInsertRowid, inputHash(chunk));
        const embedding = embeddings.at(i);
        if (!embedding) throw Error('Missing local embeddings');
        index.run(BigInt(row.lastInsertRowid), embedding, source);
      }
      db.exec('COMMIT');
      return chunks.length;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  enableSearch(mode: 'literal' | 'hybrid' = 'hybrid') {
    enableTextIndexes(this.db, mode);
  }
  lexical(query: string, k: number, sources: string[]) {
    return wordSearch(this.db, query, k, sources);
  }

  async query(
    embedding: number[],
    k: number,
    filter?: { sources?: string[] },
  ): Promise<VectorQueryHit[]> {
    if (k <= 0) return [];
    this.purgeExpired();
    // Apply the allowlist inside KNN so excluded sources never consume a slot.
    const sources = filter?.sources ?? [];
    const where = sources.length ? `AND source IN (${sources.map(() => '?').join(',')})` : '';
    const rows = this.db
      .prepare(`
      WITH nearest AS MATERIALIZED (
        SELECT rowid AS id,distance FROM vectors WHERE embedding MATCH ? AND k=? ${where}
      )
      SELECT id,body,metadata,distance FROM nearest JOIN chunks USING(id) ORDER BY distance,id
    `)
      .all(vector(embedding, this.width), BigInt(k), ...sources);
    return rows.map((row) => {
      const metadata = JSON.parse(String(row.metadata)) as ChunkMetadata;
      return {
        id: String(row.id),
        source: metadata.source,
        sourceId: metadata.sourceId,
        chunkIndex: metadata.chunkIndex,
        text: String(row.body),
        metadata,
        similarity: 1 - Number(row.distance),
      };
    });
  }
}
