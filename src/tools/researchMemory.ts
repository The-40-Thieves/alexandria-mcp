import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.ts';
import { corpusPath } from '../pipeline/providers/local.ts';
import { listSources } from '../sources/registry.ts';
import { SECURE_DIR_MODE, secureSqliteFile } from '../utils/fileMode.ts';
import { requestContext } from '../utils/http.ts';
import { projection, schema } from './privateMemory.ts';
import {
  admissibleQuote,
  anchor,
  assess,
  claimId,
  digest,
  type Passage,
  type ResearchClaim,
  revise,
  workKey,
} from './researchClaims.ts';
import { fenceResearch, type Owner } from './researchLease.ts';
export type ResearchRun = {
  runId: string;
  actor: string;
  question: string;
  started: string;
  objectives: string[];
  claims: ResearchClaim[];
};
export function requireLocalResearch() {
  if (config.TRANSPORT !== 'stdio' || requestContext.getStore()?.publicHttp)
    throw new Error('Research memory is available only on local stdio.');
}

// Only local, directly observed excerpts can authorize a claim. Never persist
// report prose, source bodies, unverified verdicts or raw model responses.
function admit(run: ResearchRun, passages: Passage[], prior?: Checkpoint) {
  const trusted = new Map(
    prior?.claims.flatMap((c) => c.evidence.map((e) => [c.id + e.id, e] as const)),
  );
  if (
    !run.actor.trim() ||
    !run.question.trim() ||
    !run.runId.trim() ||
    !Number.isFinite(Date.parse(run.started))
  )
    throw new Error('Missing research provenance');
  const policies = new Map(listSources().map((s) => [s.name, s]));
  const docs = new Map(passages.map((p) => [workKey(p), p]));
  const ids = new Set<string>();
  const claims = run.claims.map((c) => {
    if (!run.objectives[c.objective] || c.id !== claimId(c.objective, c.text) || ids.has(c.id))
      throw new Error('Invalid or duplicate claim ID');
    ids.add(c.id);
    const evaluated = assess(c);
    if (c.status !== evaluated.status) throw new Error('Unsupported claim promotion');
    const evidenceIds = new Set<string>();
    const evidence = c.evidence.map((e) => {
      const p = docs.get(workKey(e));
      const original = trusted.get(c.id + e.id);
      if (original && e.observed === original.observed) {
        if (
          evidenceIds.has(e.id) ||
          JSON.stringify({ ...e, current: false }) !==
            JSON.stringify({ ...original, current: false }) ||
          (e.current && !original.current)
        )
          throw new Error('Invalid inherited evidence');
        evidenceIds.add(e.id);
        return e;
      }
      if (!p || evidenceIds.has(e.id) || !Number.isFinite(Date.parse(e.observed)))
        throw new Error('Missing work or duplicate evidence');
      evidenceIds.add(e.id);
      const sameVersion = digest(p.text) === e.fingerprint;
      if (e.current !== (p.current && sameVersion)) throw new Error('Inconsistent source version');
      const snapshot = passages.find(
        (d) =>
          workKey(d) === workKey(e) &&
          digest(d.text) === e.fingerprint &&
          d.observed === e.observed,
      );
      if (!snapshot || snapshot.effective !== e.effective || snapshot.via !== e.via)
        throw new Error('Cannot verify passage version or observation');
      const expected = anchor(snapshot, e.start, e.end, e.stance);
      if (
        expected.id !== e.id ||
        expected.quoteHash !== e.quoteHash ||
        (e.spanLength !== undefined && e.spanLength !== snapshot.text.length) ||
        JSON.stringify(e.grade) !== JSON.stringify(snapshot.grade)
      )
        throw new Error('Invalid evidence anchor');
      if (
        e.stance === 'support' &&
        c.status === 'confirmed' &&
        !admissibleQuote(snapshot.text, e.start, e.end)
      )
        throw new Error('Unsupported claim promotion from partial or untrusted instruction text');
      const source = policies.get(e.source);
      const keep =
        source?.supportsIngest &&
        (!source.ingestPolicy ||
          source.ingestPolicy === 'allowed' ||
          source.ingestPolicy === 'attribution');
      return {
        ...e,
        attribution:
          source?.ingestPolicy === 'attribution' ? (source.homepage ?? source.name) : undefined,
        verification: keep ? 'fingerprint and span' : 'reference only; re-fetch required',
      };
    });
    if (
      c.origin === 'quote' &&
      !evidence.some((e) => e.stance === 'support' && e.quoteHash === digest(c.text))
    )
      throw new Error('Quote does not match evidence');
    if (
      c.origin === 'user' &&
      c.text !== run.question &&
      !prior?.claims.some((p) => p.origin === 'user' && c.id === p.id && c.text === p.text)
    )
      throw new Error('Cannot replace a user statement');
    const restricted = evidence.some(
      (e) => 'verification' in e && e.verification === 'reference only; re-fetch required',
    );
    return {
      ...evaluated,
      text: restricted ? undefined : c.text,
      evidence,
      ...(restricted ? { status: 'open', uncertainty: 'Reference only. Re-fetch required.' } : {}),
    };
  });
  return {
    version: 1,
    runId: run.runId,
    actor: run.actor,
    started: run.started,
    question: { origin: 'user', text: run.question },
    objectives: run.objectives,
    claims,
  };
}

// Pending rows are separate so an interrupted attempt cannot replace a committed run.
export type Checkpoint = {
  root?: string;
  tags?: string[];
  runId: string;
  savedAt: string;
  question: string;
  objectives: string[];
  claims: ResearchClaim[];
  remaining: string[];
  citations: { source: string; work: string }[];
  round: number;
  partial: boolean;
  lastCheckedAt: string | null;
  challenged: boolean;
};
type SaveOptions = {
  owner?: Owner;
  round?: number;
  partial?: boolean;
  challenged?: boolean;
  prior?: Checkpoint;
};
const missing = 'Research record unavailable in this library.';
function readRecords<T>(fallback: T, read: (db: DatabaseSync) => T): T {
  requireLocalResearch();
  const file = corpusPath();
  if (!projection.getStore() && !existsSync(file)) return fallback;
  try {
    const db = projection.getStore() ?? new DatabaseSync(file, { readOnly: true });
    try {
      if (
        !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='research_runs'").get()
      )
        return fallback;
      const pending = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='research_pending'")
        .get();
      db.exec(
        'CREATE TEMP VIEW IF NOT EXISTS available AS SELECT run_id,saved_at,snapshot FROM research_runs' +
          (pending
            ? ' UNION ALL SELECT run_id,saved_at,snapshot FROM research_pending WHERE run_id NOT IN (SELECT run_id FROM research_runs)'
            : ''),
      );
      return read(db);
    } finally {
      if (!projection.getStore()) db.close();
    }
  } catch {
    throw new Error(missing);
  }
}

export function searchResearch(term: string, limit = 5, internal = false) {
  const n = Math.max(1, Math.min(internal ? 1000 : 10, Math.floor(limit)));
  return readRecords<Array<{ runId: string; question: string; savedAt: string }>>([], (db) =>
    db
      .prepare(`
 SELECT run_id,saved_at,substr(json_extract(snapshot,'$.question.text'),1,300) AS question
 FROM available WHERE json_extract(snapshot,'$.version')=1 AND
 (run_id=? OR instr(lower(json_extract(snapshot,'$.question.text')),lower(?))>0)
 ORDER BY run_id=? DESC,saved_at DESC,run_id LIMIT ?`)
      .all(term, term, term, n)
      .map((r) => ({
        runId: String(r.run_id),
        question: String(r.question),
        savedAt: String(r.saved_at),
      })),
  );
}

export function inspectResearch(id: string): Checkpoint {
  const saved = readRecords<Checkpoint | undefined>(undefined, (db) => {
    const row = db
      .prepare(
        'SELECT saved_at,snapshot FROM available WHERE run_id=? AND length(snapshot)<=2000000',
      )
      .get(id);
    if (!row) return;
    const data = JSON.parse(String(row.snapshot));
    if (
      data.version !== 1 ||
      data.runId !== id ||
      typeof data.question?.text !== 'string' ||
      !Array.isArray(data.objectives) ||
      !Array.isArray(data.claims) ||
      data.claims.length > 560 ||
      data.objectives.length > 7 ||
      data.objectives.some((o: unknown) => typeof o !== 'string' || o.length > 600) ||
      data.question.text.length > 1000 ||
      !Number.isSafeInteger(data.round ?? 0) ||
      (data.round ?? 0) < 0
    )
      return;
    const policies = new Map(listSources().map((p) => [p.name, p]));
    const claims: ResearchClaim[] = data.claims.map((c: ResearchClaim) => {
      const restricted = c.evidence.some((e) => {
        const p = policies.get(e.source);
        return (
          !p?.supportsIngest || p.ingestPolicy === 'forbidden' || p.ingestPolicy === 'timeboxed'
        );
      });
      if (!c.text || restricted)
        return {
          ...c,
          text: '',
          status: 'open',
          uncertainty: 'Reference only. Re-fetch required.',
          evidence: c.evidence.map((e) => ({ ...e, current: false })),
        };
      if (
        c.id !== claimId(c.objective, c.text) ||
        !data.objectives[c.objective] ||
        assess(c).status !== c.status
      )
        throw new Error(missing);
      return c;
    });
    // A later observation in this library can invalidate a prior corroboration.
    const links = claims.flatMap((c) => c.evidence);
    const changed = new Set<string>();
    if (links.length) {
      const observations =
        db.prepare(`SELECT e.value AS link FROM available a,json_each(a.snapshot,'$.claims') c,json_each(c.value,'$.evidence') e
 WHERE a.run_id<>? AND a.saved_at>=? AND json_extract(a.snapshot,'$.version')=1`);
      const works = new Map(links.map((e) => [workKey(e), e]));
      for (const item of observations.iterate(id, String(row.saved_at))) {
        const observed = JSON.parse(String(item.link));
        const link = works.get(workKey(observed));
        if (
          link &&
          observed.observed > link.observed &&
          (!observed.current || observed.fingerprint !== link.fingerprint)
        )
          changed.add(workKey(link));
      }
    }
    const now = Date.now();
    for (const e of links) {
      const age = now - Date.parse(e.observed);
      e.current = e.current && age >= 0 && age < 86400000 && !changed.has(workKey(e));
    }
    const state = revise(data.objectives, claims, [], [], data.round ?? 0);
    const citations = Array.from(
      new Map(
        links.map(({ source, work }) => [workKey({ source, work }), { source, work }]),
      ).values(),
    );
    const dates = claims.flatMap((c) => c.evidence.map((e) => e.observed)).sort();
    return {
      runId: id,
      root: data.root ?? id,
      tags: data.tags ?? [],
      question: data.question.text,
      objectives: data.objectives,
      claims: state.claims,
      remaining: state.remaining,
      citations,
      savedAt: String(row.saved_at),
      round: data.round ?? 0,
      partial: !!data.partial,
      challenged: !!data.challenged,
      lastCheckedAt: dates.at(-1) ?? null,
    };
  });
  if (!saved) throw new Error(missing);
  return saved;
}

export function saveResearch(run: ResearchRun, passages: Passage[], options: SaveOptions = {}) {
  requireLocalResearch();
  if (
    passages.some((p) => p.source === 'trove') ||
    run.claims.some((c) => c.evidence.some((e) => e.source === 'trove'))
  ) {
    throw new Error('Trove is live-only. Run without saving or exclude Trove.');
  }
  const record = {
    ...admit(run, passages, options.prior),
    requestHash: options.owner?.fingerprint,
    root: options.prior?.root ?? run.runId,
    tags: options.prior?.tags ?? [],
    round: options.round ?? 0,
    partial: options.partial ?? false,
    challenged: options.challenged ?? false,
  };
  if (JSON.stringify(record).length > 2000000)
    throw new Error('Research snapshot exceeds the local size limit');
  const file = corpusPath();
  if (!projection.getStore()) mkdirSync(dirname(file), { recursive: true, mode: SECURE_DIR_MODE });
  const db = projection.getStore() ?? new DatabaseSync(file);
  try {
    if (!projection.getStore()) secureSqliteFile(file);
    db.exec(`PRAGMA busy_timeout=5000;
 ${schema}
 BEGIN IMMEDIATE;`);
    if (options.owner) fenceResearch(db, options.owner);
    // One immutable row commits every verdict and evidence link together.
    const identity = digest(
      JSON.stringify([
        run.actor,
        run.question,
        run.objectives,
        record.claims.map((c) => [
          c.id,
          c.status,
          c.origin,
          c.evidence.map((e) => [e.id, e.current, e.effective]),
        ]),
      ]),
    );
    const stamp = new Date().toISOString();
    const pending = db
      .prepare('SELECT snapshot FROM research_pending WHERE run_id=?')
      .get(run.runId);
    if (pending && JSON.parse(String(pending.snapshot)).started !== run.started)
      throw new Error('Run already checkpointed. Resume with a new run ID.');
    if (options.partial) {
      const existing = db
        .prepare('SELECT saved_at,snapshot FROM research_runs WHERE run_id=?')
        .get(run.runId);
      if (existing) {
        if (JSON.parse(String(existing.snapshot)).question.text !== run.question)
          throw new Error('This research run ID is immutable.');
        db.exec('COMMIT');
        return { runId: run.runId, savedAt: String(existing.saved_at), duplicate: true };
      } else {
        db.prepare(
          'INSERT INTO research_pending VALUES(?,?,?) ON CONFLICT(run_id) DO UPDATE SET saved_at=excluded.saved_at,snapshot=excluded.snapshot',
        ).run(run.runId, stamp, JSON.stringify(record));
      }
      db.exec('COMMIT');
      return { runId: run.runId, savedAt: stamp, duplicate: false };
    }
    const result = db
      .prepare('INSERT INTO research_runs VALUES(?,?,?,?,?) ON CONFLICT(run_id) DO NOTHING')
      .run(run.runId, run.actor, identity, stamp, JSON.stringify(record));
    const stored = db
      .prepare('SELECT identity,saved_at FROM research_runs WHERE run_id=?')
      .get(run.runId);
    if (stored?.identity !== identity)
      throw new Error(
        'This research run ID is immutable. Use a new ID for changed claims or user input.',
      );
    db.prepare('DELETE FROM research_pending WHERE run_id=?').run(run.runId);
    db.exec('COMMIT');
    return { runId: run.runId, savedAt: String(stored.saved_at), duplicate: !result.changes };
  } finally {
    if (!projection.getStore()) db.close();
    else if (db.isTransaction) db.exec('ROLLBACK');
  }
}
