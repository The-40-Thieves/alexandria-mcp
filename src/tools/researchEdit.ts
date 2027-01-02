import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { corpusPath } from '../pipeline/providers/local.ts';
import { getAdapter, readForIndex } from '../sources/registry.ts';
import { requestContext } from '../utils/http.ts';
import { researchMeter, researchUsage } from '../utils/researchBudget.ts';
import { reviewDoi } from '../utils/researchTrust.ts';
import { projection } from './privateMemory.ts';
import {
  admissibleQuote,
  anchor,
  assess,
  claimId,
  digest,
  type ResearchClaim,
  workKey,
} from './researchClaims.ts';
import { inspectResearch, requireLocalResearch } from './researchMemory.ts';
import { needsReview, observation } from './researchObservation.ts';
export const editSchema = z.object({
  evidence: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  observation: observation.optional(),
  objection: z
    .object({
      source: z.string().min(1).max(100),
      work: z.string().min(1).max(2048),
      quote: z.string().trim().min(1).max(1200),
      effective: z.iso.datetime().optional(),
    })
    .optional(),
  op: z.enum([
    'correct',
    'undo',
    'history',
    'consolidate',
    'preview_forget',
    'forget',
    'recheck',
    'flag_change',
    'tag',
  ]),
  claim: z.string().optional(),
  other: z.string().optional(),
  text: z.string().trim().min(1).max(600).optional(),
  confirm: z.string().optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  dependsOn: z.array(z.string()).max(20).optional(),
});
type Edit = z.infer<typeof editSchema>;
type Entry = {
  at: string;
  actor: string;
  reason: string;
  rule: string;
  before: ResearchClaim[];
  after: ResearchClaim[];
};
type State = {
  root?: string;
  runId: string;
  question: { text: string };
  claims: ResearchClaim[];
  history?: Entry[];
  tags?: string[];
};
const unavailable = 'Research record unavailable in this library.';
function invalidate(claims: ResearchClaim[], changed: Set<string>) {
  let progress = true;
  while (progress) {
    progress = false;
    for (const c of claims)
      if (!changed.has(c.id) && c.dependsOn?.some((id) => changed.has(id))) {
        changed.add(c.id);
        progress = true;
        c.evidence = c.evidence.map((e) => ({ ...e, current: false }));
        Object.assign(c, assess(c));
      }
  }
}
async function refresh(claims: ResearchClaim[], edit: Edit) {
  const checked = new Map<string, Promise<{ body?: string; doi?: string }>>();
  const reviews = new Map<string, ReturnType<typeof reviewDoi>>();
  const affected = new Set<string>();
  const pending = new Set<string>();
  const meter = researchMeter.getStore();
  function stopped() {
    if (
      requestContext.getStore()?.signal?.aborted ||
      (meter && (meter.exhausted || meter.calls >= meter.maxCalls || Date.now() >= meter.deadline))
    ) {
      if (meter) meter.exhausted = true;
      return true;
    }
    return false;
  }
  async function fetchWork(source: string, work: string) {
    const key = workKey({ source, work });
    if (!checked.has(key))
      checked.set(
        key,
        (async () => {
          try {
            if (stopped()) return {};
            const a = getAdapter(source);
            if (!a.supportsIngest || ['timeboxed', 'forbidden'].includes(a.ingestPolicy ?? ''))
              return {};
            const doc = await readForIndex(a, work);
            return { body: doc.text, doi: doc.doi };
          } catch {
            return {};
          }
        })(),
      );
    return (await checked.get(key)) ?? {};
  }
  if (edit.objection) {
    const c = claims.find((x) => x.id === edit.claim);
    if (!c?.text) throw Error('Select a visible claim for the new objection.');
    const { source, work, quote, effective } = edit.objection;
    if (c.pendingObjection && c.pendingObjection !== workKey({ source, work }))
      throw Error('Resolve the pending objection first.');
    const doc = await fetchWork(source, work);
    if (!doc.body) {
      pending.add(workKey({ source, work }));
      affected.add(c.id);
      c.pendingObjection = workKey({ source, work });
    } else {
      const start = doc.body.indexOf(quote);
      if (
        start < 0 ||
        doc.body.lastIndexOf(quote) !== start ||
        !admissibleQuote(doc.body, start, start + quote.length)
      )
        throw Error('Provide a unique, complete passage from the cited work.');

      delete c.pendingObjection;
      const objection = anchor(
        {
          source,
          work,
          text: doc.body,
          effective,
          observed: new Date().toISOString(),
          current: true,
        },
        start,
        start + quote.length,
        'contradict',
      );
      if (!c.evidence.some((e) => e.id === objection.id)) {
        c.evidence.push(objection);
        affected.add(c.id);
      }
    }
  }
  for (const c of claims) {
    if (c.pendingObjection) pending.add(c.pendingObjection);
    for (const e of c.evidence) {
      const key = workKey(e);
      const doc = await fetchWork(e.source, e.work);
      const doi = e.grade?.signals.review?.doi ?? doc.doi;
      let reason: string;
      if (doi) {
        if (!reviews.has(doi) && !stopped()) reviews.set(doi, reviewDoi(doi));
        const review = await reviews.get(doi)?.catch(() => undefined);
        reason = review?.status ?? 'unknown';
        if (
          review &&
          (!e.grade?.signals.review ||
            JSON.stringify({ ...review, checked: '' }) !==
              JSON.stringify({ ...e.grade.signals.review, checked: '' }))
        ) {
          const grade = e.grade ?? {
            tier: 'C',
            signals: { fullTextVerified: true, sourceTier: 3 },
          };
          e.grade = {
            tier: review.status === 'retracted' ? 'D' : grade.tier,
            signals: { ...grade.signals, review, retracted: review.status === 'retracted' },
          };
        }
      } else reason = 'clear';
      if (reason === 'clear')
        reason = !doc.body
          ? 'unknown'
          : digest(doc.body.slice(0, e.spanLength ?? doc.body.length)) === e.fingerprint
            ? 'unchanged'
            : 'changed';
      if (reason === 'unknown') {
        pending.add(key);
        if (e.current) e.awaitingCheck = true;
      }
      if (reason !== 'unchanged' && e.current) affected.add(c.id);
      if (reason === 'unchanged' && (e.current || e.awaitingCheck)) {
        if (e.awaitingCheck || Date.now() - Date.parse(e.observed) >= 86400000)
          e.observed = new Date().toISOString();
        e.current = true;
      } else e.current = false;
      if (reason !== 'unknown') delete e.awaitingCheck;
      e.check = reason;
    }
    Object.assign(c, assess(c));
  }
  invalidate(claims, affected);
  return [...pending];
}
export async function editResearch(id: string, edit: Edit, maxCalls?: number) {
  requireLocalResearch();
  const file = corpusPath();
  if (!projection.getStore() && !existsSync(file)) throw Error(unavailable);
  const visible = inspectResearch(id);
  const m = researchMeter.getStore();
  if (m && maxCalls !== undefined) m.maxCalls = Math.min(m.maxCalls, maxCalls);
  const db = projection.getStore() ?? new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;');
    const table = db.prepare('SELECT 1 FROM research_runs WHERE run_id=?').get(id)
      ? 'research_runs'
      : 'research_pending';
    if (table === 'research_pending' && !['preview_forget', 'forget', 'history'].includes(edit.op))
      throw Error('Resume the interrupted run before editing.');
    const row = db.prepare(`SELECT snapshot FROM ${table} WHERE run_id=?`).get(id);
    if (!row) throw Error(unavailable);
    const raw = String(row.snapshot);
    const s: State = JSON.parse(raw);
    const history = s.history ?? [];
    const claims = s.claims;
    const before = structuredClone(claims);
    const target = claims.find((c) => c.id === edit.claim);
    if (edit.claim && !target) throw Error('Claim unavailable.');
    if (edit.op === 'history') {
      const hidden = new Set(visible.claims.filter((c) => !c.text).map((c) => c.id));
      if (
        hidden.size ||
        history.some((h) =>
          [...h.before, ...h.after].some((c) =>
            c.evidence.some((e) => {
              const a = getAdapter(e.source);
              return !a.supportsIngest || ['forbidden', 'timeboxed'].includes(a.ingestPolicy ?? '');
            }),
          ),
        )
      )
        throw Error('Restricted history unavailable.');
      return { history, claims: visible.claims, tags: s.tags ?? [] };
    }
    let pending: string[] = [];
    if (edit.objection && edit.op !== 'recheck') throw Error('Objections require a recheck.');
    if (edit.op === 'recheck') pending = await refresh(claims, edit);
    db.exec('BEGIN IMMEDIATE');
    if (db.prepare(`SELECT snapshot FROM ${table} WHERE run_id=?`).get(id)?.snapshot !== raw)
      throw Error('Record changed. Inspect again.');
    if (edit.op === 'forget' || edit.op === 'preview_forget') {
      const rows = ['research_runs', 'research_pending'].flatMap((table) =>
        db
          .prepare(
            `SELECT run_id,snapshot FROM ${table} WHERE coalesce(json_extract(snapshot,'$.root'),run_id)=? ORDER BY run_id`,
          )
          .all(s.root ?? id)
          .map((r) => ({ table, id: String(r.run_id), snapshot: String(r.snapshot) })),
      );
      const confirm = digest(
        JSON.stringify([
          projection.getStore() ? ['postgres', process.env.ALEXANDRIA_LIBRARY] : ['sqlite', file],
          rows,
          edit.claim,
        ]),
      );
      const scope = { runs: rows.map((r) => r.id), claim: edit.claim, history: true };
      if (edit.op === 'preview_forget') return { scope, confirm };
      if (confirm !== edit.confirm)
        throw Error('Preview forgetting first. Scope or confirmation changed.');
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='research_leases'").get())
        db.prepare('DELETE FROM research_leases WHERE root=?').run(s.root ?? id);
      const removed = new Set<string>(edit.claim ? [edit.claim] : []);
      let lastSize = -1;
      while (edit.claim && removed.size !== lastSize) {
        lastSize = removed.size;
        if (edit.claim)
          for (const r of rows) {
            const record: State = JSON.parse(r.snapshot);
            for (const h of [...(record.history ?? [])].reverse())
              if (h.reason === 'correct' || h.reason === 'consolidate') {
                const added = h.after.filter(
                  (c) =>
                    !h.before.some((b) => b.id === c.id) ||
                    (h.reason === 'consolidate' &&
                      h.before.some(
                        (b) => b.text === c.text && !h.after.some((x) => x.id === b.id),
                      )),
                );
                const old = h.before.filter((c) => !h.after.some((b) => b.id === c.id));
                if ([...old, ...added].some((c) => removed.has(c.id)))
                  for (const c of [...old, ...added]) removed.add(c.id);
              }
          }
      }
      for (const r of rows) {
        if (!edit.claim) {
          db.prepare(`DELETE FROM ${r.table} WHERE run_id=?`).run(r.id);
          continue;
        }
        const record: State = JSON.parse(r.snapshot);
        const prune = (items: ResearchClaim[]) => {
          const kept = items.filter((c) => !removed.has(c.id));
          invalidate(kept, new Set(removed));
          return kept;
        };
        record.claims = prune(record.claims);
        record.history = record.history
          ?.map((h) => ({ ...h, before: prune(h.before), after: prune(h.after) }))
          .filter((h) => JSON.stringify(h.before) !== JSON.stringify(h.after));
        db.prepare(`UPDATE ${r.table} SET snapshot=? WHERE run_id=?`).run(
          JSON.stringify(record),
          r.id,
        );
      }
      db.exec('COMMIT');
      return { forgotten: scope };
    }
    if (edit.op === 'flag_change') {
      const view = visible.claims.find((c) => c.id === edit.claim && c.text);
      const link = view?.evidence.find((e) => e.id === edit.evidence);
      if (!target || !link || !edit.observation)
        throw Error('Select visible evidence and an observation.');
      if (needsReview(edit.observation)) {
        const affected = new Set<string>();
        for (const c of claims) {
          for (const e of c.evidence) {
            if (workKey(e) !== workKey(link) || e.fingerprint !== link.fingerprint) continue;
            if (!e.current && !e.awaitingCheck) continue;
            e.current = false;
            delete e.awaitingCheck;
            e.check = 'review:' + edit.observation.provider;
            affected.add(c.id);
          }
          if (affected.has(c.id)) Object.assign(c, assess(c));
        }
        invalidate(claims, affected);
      }
    } else if (edit.op === 'correct') {
      if (!target || !edit.text) throw Error('Select a claim and provide replacement text.');
      const next = claimId(target.objective, edit.text);
      if (claims.some((c) => c.id === next)) throw Error('Duplicate correction');
      if (edit.dependsOn?.some((k) => k === target.id || !claims.some((c) => c.id === k)))
        throw Error('Invalid dependency');
      invalidate(claims, new Set([target.id]));
      claims[claims.indexOf(target)] = assess({
        ...target,
        id: next,
        text: edit.text,
        origin: 'user',
        pendingObjection: undefined,
        evidence: [],
        dependsOn: edit.dependsOn,
      });
    } else if (edit.op === 'undo') {
      const last = history.at(-1);
      if (!last || !['correct', 'consolidate'].includes(last.reason))
        throw Error('No reversible last edit');
      s.claims = last.before;
    } else if (edit.op === 'consolidate') {
      const other = claims.find((c) => c.id === edit.other);
      if (
        !target ||
        !other ||
        target === other ||
        !target.text ||
        target.text !== other.text ||
        [target, other].some((c) => c.status === 'contradicted')
      )
        throw Error('Only matching non-conflicting findings can share evidence.');
      const evidence = [
        ...new Map([...target.evidence, ...other.evidence].map((e) => [e.id, e])).values(),
      ];
      if (
        target.origin === 'user' ||
        other.origin === 'user' ||
        target.dependsOn?.length ||
        other.dependsOn?.length
      )
        throw Error('Review user statements and dependencies separately');
      Object.assign(
        target,
        assess({
          ...target,
          evidence,
          alsoSupports: [
            ...new Set([
              ...(target.alsoSupports ?? []),
              other.objective,
              ...(other.alsoSupports ?? []),
            ]),
          ],
        }),
      );
      s.claims = claims.filter((c) => c !== other);
      for (const c of s.claims)
        if (c.dependsOn?.includes(other.id))
          c.dependsOn = c.dependsOn.map((k) => (k === other.id ? target.id : k));
    } else if (edit.op === 'tag') {
      if (!edit.tags) throw Error('Missing tags');
      s.tags = [...new Set(edit.tags)];
    }
    const changed = JSON.stringify(before) !== JSON.stringify(s.claims);
    if (changed)
      s.history = [
        ...history,
        {
          at: new Date().toISOString(),
          actor: 'local-stdio',
          reason: edit.op,
          rule: 'trust-v1',
          before,
          after: s.claims,
        },
      ];
    const body = JSON.stringify(s);
    if (body.length > 2000000) throw Error('History limit exceeded');
    if (changed || edit.op === 'tag')
      db.prepare('UPDATE research_runs SET snapshot=?,identity=? WHERE run_id=?').run(
        body,
        digest(body),
        id,
      );
    db.exec('COMMIT');
    return {
      changed,
      revision: s.history?.length ?? 0,
      pending,
      affected: s.claims
        .filter(
          (c) =>
            JSON.stringify(c) !== JSON.stringify(before.find((b) => b.id === c.id)) ||
            c.evidence.some((e) => e.check === 'unknown') ||
            c.pendingObjection,
        )
        .map((c) => c.id),
      tags: s.tags ?? [],
      usage: m ? researchUsage(m) : undefined,
      checkpoint: inspectResearch(id),
    };
  } finally {
    if (!projection.getStore()) db.close();
    else if (db.isTransaction) db.exec('ROLLBACK');
  }
}
