import type { DatabaseSync } from 'node:sqlite';
import type { VectorQueryHit } from '../types.ts';

export type PassageHit = Omit<VectorQueryHit, 'similarity'>;

// One transaction for both backfills and the triggers. Older clients can
// still update the corpus: synchronization is owned by SQLite.
export function enableTextIndexes(db: DatabaseSync, mode: 'literal' | 'hybrid' = 'hybrid') {
  const indexes = [['alex_grams_v1', 'trigram']];
  if (mode === 'hybrid') indexes.push(['alex_words_v1', 'unicode61']);
  const present = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  const ready = () => indexes.every(([name]) => present.get(name));
  if (ready()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!ready()) {
      for (const [name, tokenizer] of indexes) {
        if (present.get(name)) continue;
        db.exec(`CREATE VIRTUAL TABLE ${name} USING fts5(body,content='chunks',content_rowid='id',tokenize='${tokenizer}');
        CREATE TRIGGER ${name}_insert AFTER INSERT ON chunks BEGIN
        INSERT INTO ${name}(rowid,body) VALUES(new.id,new.body); END;
        CREATE TRIGGER ${name}_delete AFTER DELETE ON chunks BEGIN
        INSERT INTO ${name}(${name},rowid,body) VALUES('delete',old.id,old.body); END;
        CREATE TRIGGER ${name}_update AFTER UPDATE OF body,id ON chunks BEGIN
        INSERT INTO ${name}(${name},rowid,body) VALUES('delete',old.id,old.body);
        INSERT INTO ${name}(rowid,body) VALUES(new.id,new.body); END;
        INSERT INTO ${name}(${name}) VALUES('rebuild');`);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function literal(value: string) {
  return '"' + value.replaceAll('"', '""') + '"';
}

export function wordSearch(
  db: DatabaseSync,
  query: string,
  k: number,
  sources: string[],
): PassageHit[] {
  if (!sources.length || k <= 0) return [];
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 32);
  if (!terms.length) return [];
  enableTextIndexes(db);
  const rows = db
    .prepare(`SELECT c.id,c.body,c.metadata FROM alex_words_v1 JOIN chunks c ON c.id=alex_words_v1.rowid
 WHERE alex_words_v1 MATCH ? AND (c.expires IS NULL OR c.expires>?)
 AND json_extract(c.metadata,'$.source') IN (${sources.map(() => '?').join(',')})
 ORDER BY bm25(alex_words_v1),c.id LIMIT ?`)
    .all(terms.map(literal).join(' OR '), Date.now(), ...sources, k);
  return rows.map((row) => {
    const metadata = JSON.parse(String(row.metadata));
    return {
      id: String(row.id),
      source: metadata.source,
      sourceId: metadata.sourceId,
      chunkIndex: metadata.chunkIndex,
      text: String(row.body),
      metadata,
    };
  });
}

// Fuse passage ranks, never BM25 and cosine scores. Keep separate passages
// from the same work until the caller applies its presentation rules.
export function fusePassages(dense: PassageHit[], words: PassageHit[], limit: number) {
  const scores = new Map<string, { hit: PassageHit; score: number }>();
  for (const list of [dense, words])
    for (const [i, hit] of list.entries()) {
      const row = scores.get(hit.id) ?? { hit, score: 0 };
      row.score += 1 / (61 + i);
      scores.set(hit.id, row);
    }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.hit);
}
