import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { load } from 'sqlite-vec';
import '../src/sources/all.ts';
import {
  buildVectorStoreProvider,
  closeLocalStore,
  indexProfile,
} from '../src/pipeline/providers/index.ts';
import { corpusPath } from '../src/pipeline/providers/local.ts';
import { PostgresVectorStore } from '../src/pipeline/providers/postgres.ts';
import { SqliteVectorStore } from '../src/pipeline/providers/sqlite.ts';
import { listSources } from '../src/sources/registry.ts';
import { empty, restore, snapshot } from '../src/tools/privateMemory.ts';
import { digest } from '../src/tools/researchClaims.ts';
import { requireLocalResearch } from '../src/tools/researchMemory.ts';
import type { ChunkMetadata } from '../src/types.ts';

type Row = {
  namespace: string;
  doc: string;
  ordinal: number;
  body: string;
  metadata: ChunkMetadata;
  embedding: number[];
  expires: string | null;
};
type Copy = { rows: Row[]; research: string; model: string };
function local(file: string): Copy {
  const db = new DatabaseSync(file, { allowExtension: true, readOnly: true });
  try {
    load(db);
    db.enableLoadExtension(false);
    db.exec('BEGIN');
    const profile = db.prepare("SELECT name FROM sqlite_master WHERE name='corpus_config'").get();
    const model = profile
      ? String(db.prepare('SELECT model FROM corpus_config').get()?.model)
      : indexProfile().model;
    const rows = profile
      ? db
          .prepare(
            'SELECT namespace,doc,ordinal,body,metadata,expires,embedding FROM chunks JOIN vectors ON vectors.rowid=chunks.id ORDER BY namespace,doc,ordinal',
          )
          .all()
          .map((r) => ({
            namespace: String(r.namespace),
            doc: String(r.doc),
            ordinal: Number(r.ordinal),
            body: String(r.body),
            metadata: JSON.parse(String(r.metadata)),
            expires: r.expires === null ? null : new Date(Number(r.expires)).toISOString(),
            embedding: Array.from(
              new Float32Array((r.embedding as Uint8Array).slice().buffer as ArrayBuffer),
            ),
          }))
      : [];
    if (profile && rows.length !== Number(db.prepare('SELECT count(*) n FROM chunks').get()?.n))
      throw Error('Incomplete local vectors');
    return { rows, research: snapshot(db), model };
  } finally {
    db.close();
  }
}
export function populate(file: string, copy: Copy, progress?: () => void) {
  closeLocalStore();
  new SqliteVectorStore(file, indexProfile()).close();
  const db = new DatabaseSync(file, { allowExtension: true });
  try {
    load(db);
    db.enableLoadExtension(false);
    db.exec('BEGIN IMMEDIATE');
    if (db.prepare('SELECT 1 FROM chunks LIMIT 1').get() || snapshot(db) !== empty)
      throw Error('Destination changed');
    restore(db, copy.research);
    for (const r of copy.rows) {
      const key = db
        .prepare(
          'INSERT INTO chunks(namespace,doc,ordinal,body,metadata,expires) VALUES(?,?,?,?,?,?)',
        )
        .run(
          r.namespace,
          r.doc,
          r.ordinal,
          r.body,
          JSON.stringify(r.metadata),
          r.expires ? Date.parse(r.expires) : null,
        );
      db.prepare('INSERT INTO vectors(rowid,embedding,source) VALUES(?,?,?)').run(
        BigInt(key.lastInsertRowid),
        Float32Array.from(r.embedding),
        r.metadata.source,
      );
      progress?.();
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}
export async function migrate(direction: 'push' | 'pull', confirm?: string, progress?: () => void) {
  requireLocalResearch();
  const file = corpusPath();
  const pg = await buildVectorStoreProvider('postgres');
  if (!(pg instanceof PostgresVectorStore)) throw Error('Missing PostgreSQL configuration');
  const profile = indexProfile();
  const disk = existsSync(file) ? local(file) : { rows: [], research: empty, model: profile.model };
  const cloud = await pg.transaction(
    false,
    async (c) => {
      const rows = (
        await c.query(
          'SELECT namespace,doc,ordinal,body,metadata,embedding::text,expires FROM alexandria.chunks JOIN alexandria.documents USING(library,namespace,doc) WHERE library=$1 ORDER BY namespace,doc,ordinal',
          [pg.library],
        )
      ).rows.map((r) => ({
        ...r,
        embedding: JSON.parse(r.embedding),
        expires: r.expires?.toISOString() ?? null,
      }));
      const research =
        (await c.query('SELECT body FROM alexandria.research WHERE library=$1', [pg.library]))
          .rows[0]?.body ?? empty;
      return { rows, research, model: profile.model } as Copy;
    },
    true,
  );
  const [src, dst] = direction === 'push' ? [disk, cloud] : [cloud, disk];
  const allowed = new Set(
    listSources()
      .filter(
        (s) => s.supportsIngest && ['allowed', 'attribution'].includes(s.ingestPolicy ?? 'allowed'),
      )
      .map((s) => s.name),
  );
  const rows = src.rows.filter(
    (r) =>
      allowed.has(r.metadata.source) &&
      !r.expires &&
      !r.metadata.expiresAt &&
      r.doc === r.metadata.sourceId &&
      r.ordinal === r.metadata.chunkIndex,
  );
  const { runs, pending } = JSON.parse(src.research);
  const restricted = [...runs, ...pending].some((r) => {
    const data = JSON.parse(r.snapshot);
    return [
      ...data.claims,
      ...(data.history ?? []).flatMap((h: { before: unknown[]; after: unknown[] }) => [
        ...h.before,
        ...h.after,
      ]),
    ].some((c) => c.evidence.some((e: { source: string }) => !allowed.has(e.source)));
  });
  const info = {
    direction,
    library: pg.library,
    local: file,
    source: src.model,
    destination: dst.model,
    compatible:
      src.model === dst.model &&
      rows.every((r) => r.embedding.length === profile.width && r.embedding.every(Number.isFinite)),
    reembeddingCost: 0,
    passages: rows.length,
    skippedRestrictedOrExpiring: src.rows.length - rows.length,
    restrictedResearch: restricted,
    runs: runs.length,
    pending: pending.length,
    conflict: dst.rows.length > 0 || dst.research !== empty,
  };
  const scope = new URL(process.env.ALEXANDRIA_DATABASE_URL ?? '');
  const token = digest(JSON.stringify([scope.host, scope.pathname, info, src, dst]));
  if (!confirm) return { ...info, confirm: token };
  if (
    token !== confirm ||
    info.conflict ||
    restricted ||
    !info.compatible ||
    src.model !== profile.model
  )
    throw Error(
      'Stale preview, restricted research, nonempty destination or incompatible profiles. Use an empty destination and rebuild incompatible sources manually.',
    );
  if (direction === 'push') {
    await pg.transaction(true, async (c) => {
      await c.query(
        'LOCK TABLE alexandria.documents,alexandria.research IN SHARE ROW EXCLUSIVE MODE',
      );
      if (
        (
          await c.query(
            'SELECT 1 FROM alexandria.documents WHERE library=$1 UNION ALL SELECT 1 FROM alexandria.research WHERE library=$1 LIMIT 1',
            [pg.library],
          )
        ).rowCount
      )
        throw Error('Destination changed');
      if (src.research !== empty)
        await c.query('INSERT INTO alexandria.research(library,body) VALUES($1,$2)', [
          pg.library,
          src.research,
        ]);
      const docs = new Set<string>();
      for (const r of rows) {
        const k = JSON.stringify([r.namespace, r.doc]);
        if (!docs.has(k))
          await c.query(
            'INSERT INTO alexandria.documents(library,namespace,doc) VALUES($1,$2,$3)',
            [pg.library, r.namespace, r.doc],
          );
        docs.add(k);
        await c.query(
          'INSERT INTO alexandria.chunks(library,namespace,doc,ordinal,body,metadata,embedding,width) VALUES($1,$2,$3,$4,$5,$6,$7::vector,$8)',
          [
            pg.library,
            r.namespace,
            r.doc,
            r.ordinal,
            r.body,
            r.metadata,
            JSON.stringify(r.embedding),
            profile.width,
          ],
        );
        progress?.();
      }
    });
  } else populate(file, { ...src, rows }, progress);
  return { ...info, confirm: 'completed' };
}
if (import.meta.main) {
  const direction = process.argv[2];
  if (direction !== 'push' && direction !== 'pull')
    throw Error('migrate.ts push|pull [preview digest]');
  console.log(JSON.stringify(await migrate(direction, process.argv[3]), null, 2));
}
