import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { buildVectorStoreProvider, resolveConfig } from '../pipeline/providers/index.ts';
import { PostgresVectorStore } from '../pipeline/providers/postgres.ts';
import { requireLocalResearch } from './researchMemory.ts';

export const publish = new AsyncLocalStorage<() => Promise<void>>();
export const projection = new AsyncLocalStorage<DatabaseSync>();
export const schema = ` CREATE TABLE IF NOT EXISTS research_runs(
 run_id TEXT PRIMARY KEY, actor TEXT NOT NULL, identity TEXT NOT NULL,
 saved_at TEXT NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
 );
 CREATE TABLE IF NOT EXISTS research_leases(run_id TEXT PRIMARY KEY,root TEXT NOT NULL,token TEXT NOT NULL,fingerprint TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS research_pending(run_id TEXT PRIMARY KEY,saved_at TEXT NOT NULL,snapshot TEXT NOT NULL);
`;
export function snapshot(db: DatabaseSync, includeLeases = false) {
  const rows = (name: string) =>
    db.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(name)
      ? db.prepare('SELECT * FROM ' + name + ' ORDER BY run_id').all()
      : [];
  const leases = includeLeases ? rows('research_leases') : [];
  return JSON.stringify({
    runs: rows('research_runs'),
    pending: rows('research_pending'),
    ...(leases.length ? { leases } : {}),
  });
}
export const empty = '{"runs":[],"pending":[]}';
export function restore(db: DatabaseSync, raw: string) {
  db.exec(schema);
  const { runs, pending, leases = [] } = JSON.parse(raw);
  for (const r of leases)
    db.prepare('INSERT INTO research_leases VALUES(?,?,?,?,?)').run(
      r.run_id,
      r.root,
      r.token,
      r.fingerprint,
      r.expires,
    );
  for (const r of runs)
    db.prepare('INSERT INTO research_runs VALUES(?,?,?,?,?)').run(
      r.run_id,
      r.actor,
      r.identity,
      r.saved_at,
      r.snapshot,
    );
  for (const r of pending)
    db.prepare('INSERT INTO research_pending VALUES(?,?,?)').run(r.run_id, r.saved_at, r.snapshot);
}
export async function privateMemory<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  if (!enabled || resolveConfig().vectorStore !== 'postgres') return run();
  requireLocalResearch();
  const store = await buildVectorStoreProvider('postgres');
  if (!(store instanceof PostgresVectorStore)) throw Error('Private store required');
  const prior = await store.transaction(
    false,
    async (c) =>
      (
        await c.query('SELECT version,body FROM alexandria.research WHERE library=$1', [
          store.library,
        ])
      ).rows[0],
  );
  const db = new DatabaseSync(':memory:');
  try {
    restore(db, prior?.body ?? empty);
    let version = prior?.version;
    let before = snapshot(db, true);
    // Publish the reservation before any provider work. Use a fresh short
    // transaction for each checkpoint, never hold a connection across inference.
    const flush = async () => {
      const after = snapshot(db, true);
      if (before === after) return;
      const saved = await store.transaction(true, async (c) => {
        const args = [store.library, after];
        const result =
          version === undefined
            ? await c.query(
                'INSERT INTO alexandria.research(library,body) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING version',
                args,
              )
            : await c.query(
                'UPDATE alexandria.research SET body=$2,version=version+1 WHERE library=$1 AND version=$3 RETURNING version',
                [...args, version],
              );
        return result.rows[0]?.version;
      });
      if (saved === undefined)
        throw Error('Research changed on another device. Reopen before retrying.');
      version = saved;
      before = after;
    };
    const result = await publish.run(flush, () => projection.run(db, run));
    if (db.isTransaction) db.exec('ROLLBACK');
    await flush();
    return result;
  } finally {
    db.close();
  }
}
