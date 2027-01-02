import { Client } from 'pg';
import type { Chunk, ChunkMetadata, VectorQueryHit, VectorStoreProvider } from '../../types.ts';

// pg-protocol uses NUL-terminated startup fields. Check before URL normalization
// (which removes tabs and newlines) and after decoding individual values.
function field(value: string) {
  for (const c of value) {
    const code = c.charCodeAt(0);
    if (code < 32 || code === 127) throw Error('Invalid ALEXANDRIA_DATABASE_URL');
  }
  return value;
}

function requireSafeEnvironment() {
  // pg consults these at Client construction even for an explicit config object.
  if ([process.env.PGOPTIONS, process.env.PGREPLICATION].some(Boolean))
    throw Error('Unsupported PostgreSQL startup environment');
}

function connectionSettings(url: URL, local: boolean) {
  const seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (seen.has(key)) throw Error();
    seen.add(key);
    switch (key) {
      case 'sslmode':
        if (!['verify-full', 'require'].includes(value) && !(local && value === 'disable'))
          throw Error();
        break;
      case 'channel_binding':
        // pg can negotiate channel binding when offered, but cannot require it.
        if (value !== 'prefer') throw Error();
        break;
      default:
        throw Error();
    }
  }
  const tls = !local || ['verify-full', 'require'].includes(url.searchParams.get('sslmode') ?? '');
  return { ssl: tls ? { rejectUnauthorized: true } : false, enableChannelBinding: tls };
}

export function postgresOptions(connection: string) {
  requireSafeEnvironment();
  try {
    if (connection.includes('%00') || !/^postgres(?:ql)?:\/\//i.test(connection)) throw Error();
    const url = new URL(field(connection));
    if (
      url.hash ||
      !url.hostname ||
      url.hostname.includes('%') ||
      url.pathname.length < 2 ||
      url.pathname.slice(1).includes('/') ||
      url.port === '0'
    )
      throw Error();
    const host = field(url.hostname).toLowerCase();
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
    const user = field(
      url.username ? decodeURIComponent(url.username) : (process.env.PGUSER ?? ''),
    );
    const password = field(
      url.password ? decodeURIComponent(url.password) : (process.env.PGPASSWORD ?? ''),
    );
    const database = field(decodeURIComponent(url.pathname.slice(1)));
    if (!local && (!user || !password)) throw Error();
    return {
      host: host.replace(/^\[|\]$/g, ''),
      port: Number(url.port || 5432),
      user,
      password,
      database,
      ...connectionSettings(url, local),
      sslnegotiation: 'postgres' as const,
      application_name: 'alexandria',
      connectionTimeoutMillis: 15000,
      statement_timeout: 30000,
    };
  } catch {
    // URL parser errors can carry the full DSN, including the password.
    throw Error('Invalid ALEXANDRIA_DATABASE_URL');
  }
}

export interface IndexProfile {
  model: string;
  width: number;
}

function checkVector(values: number[] | undefined, width: number) {
  if (
    !values ||
    values.length !== width ||
    !values.every(Number.isFinite) ||
    !new Float32Array(values).every(Number.isFinite)
  )
    throw new Error('Incompatible embedding dimensions. Re-index with the selected profile.');
  return JSON.stringify(values);
}

export class PostgresVectorStore implements VectorStoreProvider {
  private readonly options;
  readonly library: string;
  private readonly profile: IndexProfile;

  constructor(connection: string, library: string, profile: IndexProfile) {
    this.library = library;
    this.profile = profile;
    if (!library.trim() || !profile.model || ![768, 1536].includes(profile.width))
      throw new Error('Invalid library or model profile');
    this.options = postgresOptions(connection);
  }

  async transaction<T>(
    write: boolean,
    fn: (client: Client) => Promise<T>,
    preview = false,
  ): Promise<T> {
    requireSafeEnvironment();
    const client = new Client(this.options);
    let mismatch = false;
    let connected = false;
    try {
      await client.connect();
      connected = true;
      await client.query(preview ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      const args = [this.library, this.profile.model, this.profile.width];
      if (write)
        await client.query(
          'INSERT INTO alexandria.libraries VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
          args,
        );
      const { rows } = await client.query(
        'SELECT model,width FROM alexandria.libraries WHERE library=$1',
        [this.library],
      );
      if (
        rows.length &&
        (rows[0].model !== this.profile.model || rows[0].width !== this.profile.width)
      ) {
        mismatch = true;
        throw new Error();
      }
      if (!preview)
        await client.query('DELETE FROM alexandria.documents WHERE library=$1 AND expires<=now()', [
          this.library,
        ]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch {
      if (connected) await client.query('ROLLBACK').catch(() => undefined);
      throw new Error(
        mismatch
          ? 'Incompatible PostgreSQL index. Select another library or re-index.'
          : 'PostgreSQL transaction failed. Check connection, migration 001, permissions and vector dimensions.',
      );
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async isDuplicate(doc: string, namespace: string) {
    return this.transaction(
      false,
      async (c) =>
        (
          await c.query(
            'SELECT 1 FROM alexandria.documents WHERE library=$1 AND namespace=$2 AND doc=$3',
            [this.library, namespace, doc],
          )
        ).rows.length > 0,
    );
  }

  async upsert(chunks: Chunk[], embeddings: number[][], namespace: string) {
    if (!chunks.length) return 0;
    if (chunks.length !== embeddings.length) throw new Error('Missing embeddings');
    const { sourceId, source, expiresAt } = chunks[0].metadata;
    if (expiresAt !== undefined && !(Date.parse(expiresAt) > Date.now()))
      throw new Error('Invalid or expired retention deadline');
    const rows = chunks.map(({ metadata, text }, i) => {
      if (
        metadata.sourceId !== sourceId ||
        metadata.source !== source ||
        metadata.expiresAt !== expiresAt
      )
        throw new Error('Expected one document and retention policy');
      return { metadata, body: text, embedding: checkVector(embeddings.at(i), this.profile.width) };
    });
    return this.transaction(true, async (c) => {
      const args = [this.library, namespace, sourceId];
      const claim = await c.query(
        'INSERT INTO alexandria.documents VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [...args, expiresAt ?? null],
      );
      if (!claim.rowCount) return 0;
      for (let i = 0; i < rows.length; i += 50) {
        await c.query(
          `INSERT INTO alexandria.chunks(library,namespace,doc,ordinal,body,metadata,embedding,width)
     SELECT $1,$2,$3,(x->'metadata'->>'chunkIndex')::int,x->>'body',x->'metadata',(x->>'embedding')::vector,$4
     FROM jsonb_array_elements($5::jsonb) x`,
          [...args, this.profile.width, JSON.stringify(rows.slice(i, i + 50))],
        );
      }
      return rows.length;
    });
  }

  async query(
    vector: number[],
    k: number,
    filter?: { sources?: string[] },
  ): Promise<VectorQueryHit[]> {
    if (k <= 0) return [];
    const input = checkVector(vector, this.profile.width);
    return this.transaction(false, async (c) => {
      const { rows } = await c.query(
        `SELECT id,body,metadata,1-(embedding <=> $2::vector) as similarity
    FROM alexandria.chunks WHERE library=$1 AND EXISTS(SELECT 1 FROM alexandria.libraries WHERE library=$1 AND model=$5) AND ($3::text[] IS NULL OR metadata->>'source'=ANY($3))
    ORDER BY embedding <=> $2::vector,id LIMIT $4`,
        [
          this.library,
          input,
          filter?.sources?.length ? filter.sources : null,
          k,
          this.profile.model,
        ],
      );
      return rows.map((row) => {
        const m: ChunkMetadata = row.metadata;
        return {
          id: String(row.id),
          source: m.source,
          sourceId: m.sourceId,
          chunkIndex: m.chunkIndex,
          text: row.body,
          metadata: m,
          similarity: row.similarity,
        };
      });
    });
  }
}
