import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.ts';
import { requestLogger } from '../log.ts';
import { localDirectory } from '../pipeline/providers/local.ts';
import { SECURE_DIR_MODE, secureSqliteFile } from './fileMode.ts';
import { nanos, PRICE_VERSION, type Quote } from './researchPrices.ts';

export type ResearchMeter = {
  signal?: AbortSignal;
  calls: number;
  tokens: number;
  maxCalls: number;
  exhausted: boolean;
  deadline: number;
  cost?: number;
  cacheHits?: number;
  unpriced?: number;
  degraded?: boolean;
};
export const researchMeter = new AsyncLocalStorage<ResearchMeter>();
export function withMeter<T>(fn: () => Promise<T>) {
  if (researchMeter.getStore()) return fn();
  return researchMeter.run(
    { calls: 0, tokens: 0, maxCalls: Infinity, deadline: Infinity, exhausted: false },
    fn,
  );
}

export function spendingLimited() {
  return (
    config.ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD !== undefined ||
    config.ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD !== undefined
  );
}
export function researchUsage(m: ResearchMeter) {
  return {
    calls: m.calls,
    tokens: m.tokens,
    partial: m.exhausted || !!m.degraded,
    costUsd: (m.cost ?? 0) / 1e9,
    cacheHits: m.cacheHits ?? 0,
    unpriced: m.unpriced ?? 0,
    priceVersion: PRICE_VERSION,
  };
}

export class BudgetError extends Error {
  readonly hard: boolean;
  constructor(message: string, hard = false) {
    super(message);
    this.hard = hard;
  }
}
function logAttempt(
  service: string,
  outcome: string,
  amount: number | null,
  attempt = 1,
  units?: number,
  attemptId = randomUUID(),
  delta = amount,
) {
  requestLogger().info(
    {
      priceVersion: PRICE_VERSION,
      service,
      outcome,
      attempt,
      attemptId,
      deltaUsd: delta === null ? null : delta / 1e9,
      costUsd: amount === null ? null : amount / 1e9,
      units,
    },
    'upstream usage',
  );
}
export function recordCache(service: string) {
  const m = researchMeter.getStore();
  if (!m) return;
  m.cacheHits = (m.cacheHits ?? 0) + 1;
  logAttempt(service, 'cache', 0);
}
type Scope = { name: string; calls?: number; usd?: string };
function limits(): Scope[] {
  return [
    {
      name: 'deployment',
      calls: config.ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY,
      usd: config.ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD,
    },
    {
      name: `client:${config.ALEXANDRIA_RESEARCH_CLIENT ?? 'local'}`,
      calls: config.ALEXANDRIA_RESEARCH_CLIENT_DAILY,
      usd: config.ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD,
    },
  ].filter((s) => s.calls !== undefined || s.usd !== undefined);
}

// Keep the existing request counters intact. Money is accumulated separately in
// integer nanodollars. Both scopes reserve under the same write lock. Settlement
// adjusts the original UTC day even if a response arrives after midnight.
function ledger(file: string, scopes: Scope[], day: string, delta: number, reserving: boolean) {
  if (!scopes.length) return;
  if (file.trim() === '' || file === ':memory:' || file.startsWith('file:'))
    throw Error('Persistent budget ledger required');
  mkdirSync(dirname(file), { recursive: true, mode: SECURE_DIR_MODE });
  const db = new DatabaseSync(file);
  try {
    secureSqliteFile(file);
    db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS usage(day TEXT,scope TEXT,calls INTEGER,PRIMARY KEY(day,scope));
 CREATE TABLE IF NOT EXISTS spend(day TEXT,scope TEXT,nanos INTEGER NOT NULL CHECK (nanos>=0),PRIMARY KEY(day,scope));
 BEGIN IMMEDIATE`);
    for (const s of scopes) {
      if (reserving && s.calls !== undefined) {
        const n = db.prepare('SELECT calls FROM usage WHERE day=? AND scope=?').get(day, s.name);
        if (Number(n?.calls ?? 0) >= s.calls)
          throw new BudgetError('Research request budget exhausted', true);
        db.prepare(
          'INSERT INTO usage VALUES(?,?,1) ON CONFLICT(day,scope) DO UPDATE SET calls=calls+1',
        ).run(day, s.name);
      }
      if (s.usd === undefined || !delta) continue;
      if (reserving) {
        const n = db.prepare('SELECT nanos FROM spend WHERE day=? AND scope=?').get(day, s.name);
        if (Number(n?.nanos ?? 0) + delta > nanos(s.usd))
          throw new BudgetError('Research spending budget exhausted');
      }
      if (delta > 0) {
        db.prepare(
          'INSERT INTO spend VALUES(?,?,?) ON CONFLICT(day,scope) DO UPDATE SET nanos=nanos+excluded.nanos',
        ).run(day, s.name, delta);
      } else if (
        !db
          .prepare('UPDATE spend SET nanos=nanos+? WHERE day=? AND scope=?')
          .run(delta, day, s.name).changes
      )
        throw Error('Missing reservation');
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

export function reserveResearchCall(quote: Quote = { service: 'source', reserve: 0 }, attempt = 1) {
  const m = researchMeter.getStore();
  if (!m) return;
  m.signal?.throwIfAborted();
  const { service, reserve } = quote;
  const scopes = limits();
  const capped = scopes.some((s) => s.usd !== undefined);
  const day = new Date().toISOString().slice(0, 10);
  const file = config.ALEXANDRIA_RESEARCH_LEDGER ?? join(localDirectory(), 'research-usage.sqlite');
  try {
    if (m.exhausted || m.calls >= m.maxCalls || Date.now() >= m.deadline)
      throw new BudgetError('Research request budget exhausted', true);
    if (m.degraded && reserve !== 0)
      throw new BudgetError('Research spending budget unavailable. Free sources only.');

    if (capped && reserve === null)
      throw new BudgetError('Research spending budget cannot price this service');
    ledger(file, scopes, day, reserve ?? 0, true);
  } catch (err) {
    if (err instanceof BudgetError && !err.hard) m.degraded = true;
    else m.exhausted = true;
    logAttempt(service, 'denied', 0, attempt);
    if (err instanceof BudgetError) throw err;
    throw new BudgetError('Research budget exhausted or unavailable');
  }
  const attemptId = randomUUID();
  m.calls++;
  if (reserve === null) m.unpriced = (m.unpriced ?? 0) + 1;
  m.cost = (m.cost ?? 0) + (reserve ?? 0);
  logAttempt(
    service,
    reserve === null ? 'unpriced' : reserve ? 'reserved' : 'free',
    reserve,
    attempt,
    undefined,
    attemptId,
  );
  let settled = false;
  return (actual?: number, units?: number, status?: number) => {
    if (settled) return;
    settled = true;
    if (
      reserve !== 0 &&
      (status === 429 || (capped && status !== undefined && (status < 200 || status >= 400)))
    ) {
      m.degraded = true;
    }
    // Missing or ambiguous usage retains the full reservation. Never refund failures.
    if (reserve === null || actual === undefined || !Number.isSafeInteger(actual) || actual < 0) {
      if (reserve !== 0)
        logAttempt(
          service,
          status === 429 ? 'rate-limited' : 'retained',
          reserve,
          attempt,
          units,
          attemptId,
          0,
        );
      return;
    }
    const delta = actual - reserve;
    if (delta > 0) {
      m.exhausted = true;
      m.degraded = true;
    }
    if (delta) {
      try {
        ledger(file, scopes, day, delta, false);
      } catch {
        m.exhausted = true;
        throw new BudgetError('Research budget settlement unavailable');
      }
      m.cost = (m.cost ?? 0) + delta;
    }
    logAttempt(
      service,
      delta > 0 ? 'overrun' : 'settled',
      actual,
      attempt,
      units,
      attemptId,
      delta,
    );
  };
}
export function addResearchTokens(tokens?: number) {
  const m = researchMeter.getStore();
  if (m && tokens && Number.isSafeInteger(tokens) && tokens > 0) m.tokens += tokens;
}
