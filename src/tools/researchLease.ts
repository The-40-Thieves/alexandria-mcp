import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { corpusPath } from '../pipeline/providers/local.ts';
import { SECURE_DIR_MODE, secureSqliteFile } from '../utils/fileMode.ts';
import type { LibraryResearchOptions } from './libraryResearch.ts';
import { projection, schema } from './privateMemory.ts';
import { digest } from './researchClaims.ts';

export type Owner = { id: string; token: string; fingerprint: string };
type Receipt = { runId: string; savedAt: string; duplicate: true; partial: boolean };

function transaction<T>(fn: (db: DatabaseSync) => T): T {
  const file = corpusPath();
  const projected = projection.getStore();
  if (!projected) mkdirSync(dirname(file), { recursive: true, mode: SECURE_DIR_MODE });
  const db = projected ?? new DatabaseSync(file);
  try {
    if (!projected) secureSqliteFile(file);
    db.exec('PRAGMA busy_timeout=5000;' + schema + ' BEGIN IMMEDIATE;');
    const value = fn(db);
    db.exec('COMMIT');
    return value;
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    if (!projected) db.close();
  }
}

export function acquireResearch(
  query: string,
  options: LibraryResearchOptions,
  id: string,
  root: string,
): Owner | Receipt {
  const fingerprint = digest(
    JSON.stringify([
      query.trim(),
      options.resumeId ?? null,
      options.refresh ?? false,
      options.depth ?? 2,
      options.breadth ?? 4,
      options.maxMinutes ?? 6,
      options.maxCalls ?? null,
      options.expandGraph ?? false,
    ]),
  );
  return transaction<Owner | Receipt>((db) => {
    const now = Date.now();
    db.prepare('DELETE FROM research_leases WHERE expires<=?').run(now);
    const active = db.prepare('SELECT fingerprint FROM research_leases WHERE run_id=?').get(id);
    const saved = db
      .prepare(`SELECT saved_at,json_extract(snapshot,'$.requestHash') AS hash,0 AS partial FROM research_runs WHERE run_id=?
      UNION ALL SELECT saved_at,json_extract(snapshot,'$.requestHash'),1 FROM research_pending WHERE run_id=? LIMIT 1`)
      .get(id, id);
    if ((active && active.fingerprint !== fingerprint) || (saved && saved.hash !== fingerprint))
      throw Error('This research run ID is immutable. Use a new ID for changed input.');
    if (active)
      throw Error('Research already running or outcome uncertain. Inspect before retrying.');
    if (saved)
      return {
        runId: id,
        savedAt: String(saved.saved_at),
        duplicate: true,
        partial: !!saved.partial,
      };
    if (Number(db.prepare('SELECT count(*) AS n FROM research_leases').get()?.n) >= 256)
      throw Error('Research reservation limit reached.');
    const token = randomUUID();
    // All MCP research budgets are at most 30 minutes. Allow a minute for finalization.
    db.prepare('INSERT INTO research_leases VALUES(?,?,?,?,?)').run(
      id,
      root,
      token,
      fingerprint,
      now + Math.min(31 * 60000, ((options.maxMinutes ?? 6) + 1) * 60000),
    );
    return { id, token, fingerprint };
  });
}

export function fenceResearch(db: DatabaseSync, owner: Owner) {
  if (
    !db
      .prepare('SELECT 1 FROM research_leases WHERE run_id=? AND token=? AND expires>?')
      .get(owner.id, owner.token, Date.now())
  )
    throw Error('Stale research worker. Inspect the checkpoint before resuming.');
}

export function releaseResearch(owner: Owner, uncertain: boolean) {
  transaction((db) => {
    if (
      uncertain &&
      !db
        .prepare(
          'SELECT 1 FROM research_runs WHERE run_id=? UNION ALL SELECT 1 FROM research_pending WHERE run_id=?',
        )
        .get(owner.id, owner.id)
    ) {
      db.prepare("UPDATE research_leases SET token='',expires=? WHERE run_id=? AND token=?").run(
        Date.now() + 86400000,
        owner.id,
        owner.token,
      );
    } else
      db.prepare('DELETE FROM research_leases WHERE run_id=? AND token=?').run(
        owner.id,
        owner.token,
      );
  });
}
