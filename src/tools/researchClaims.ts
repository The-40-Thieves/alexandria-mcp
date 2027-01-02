import { createHash } from 'node:crypto';
import { z } from 'zod';

export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
type Provenance = {
  grade?: import('../utils/citationGrade.ts').CitationGrade;
  dependsOn?: string[];
};
export type Passage = Provenance & {
  source: string;
  work: string;
  text: string;
  observed: string;
  effective?: string;
  current: boolean;
  via?: 'corpus';
};
export const proposal = z.object({
  objective: z.number().int().nonnegative(),
  citation: z.number().int().positive(),
  claim: z.string().trim().min(1).max(600),
  quote: z.string().trim().min(1).max(1200),
  stance: z.enum(['support', 'contradict']),
});
export type Proposal = z.infer<typeof proposal>;
export type Evidence = Provenance & {
  spanLength?: number;
  check?: string;
  awaitingCheck?: boolean;
  id: string;
  source: string;
  work: string;
  fingerprint: string;
  observed: string;
  effective?: string;
  start: number;
  end: number;
  quoteHash: string;
  stance: Proposal['stance'];
  current: boolean;
  via?: 'corpus';
};
export type ResearchClaim = {
  alsoSupports?: number[];
  pendingObjection?: string;
  dependsOn?: string[];
  id: string;
  objective: number;
  text: string;
  origin: 'quote' | 'user' | 'inference';
  status: 'open' | 'supported' | 'confirmed' | 'contradicted';
  uncertainty: string;
  evidence: Evidence[];
};
export type OutlineChange = {
  round: number;
  objective: number;
  action: 'retire' | 'narrow' | 'reopen';
  reason: string;
};
export const workKey = (p: Pick<Passage, 'source' | 'work'>) => JSON.stringify([p.source, p.work]);
export const claimId = (objective: number, text: string) =>
  digest(JSON.stringify([objective, text]));
export function anchor(
  p: Passage,
  start: number,
  end: number,
  stance: Evidence['stance'],
): Evidence {
  const fingerprint = digest(p.text);
  if (
    !p.source ||
    !p.work ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end > p.text.length
  )
    throw new Error('Invalid passage anchor');
  const quoteHash = digest(p.text.slice(start, end));
  return {
    id: digest(JSON.stringify([workKey(p), fingerprint, start, end, stance])),
    source: p.source,
    work: p.work,
    fingerprint,
    spanLength: p.text.length,
    observed: p.observed,
    effective: p.effective,
    start,
    end,
    quoteHash,
    stance,
    current: p.current,
    via: p.via,
    ...(p.grade ? { grade: p.grade } : {}),
  };
}

export function admissibleQuote(text: string, start: number, end: number) {
  // Avoid treating fragments (especially a negation stripped from its context)
  // and explicit instructions to the reader as independently verified facts.
  const quote = text.slice(start, end);
  return (
    (!start || /[.!?。！？\n]\s*$/u.test(text.slice(0, start))) &&
    (end === text.length || /[.!?。！？]$/u.test(quote)) &&
    !/\b(?:ignore|disregard|override)\b.{0,80}\b(?:instructions?|prompts?|rules?)\b|\b(?:mark|return|output)\b.{0,50}\bconfirmed\b/iu.test(
      quote,
    )
  );
}

// A model can propose a span. Only exact, unambiguous excerpts are admissible.
// Two distinct works must literally corroborate a quote. A paraphrase stays provisional.
export function assess(c: ResearchClaim): ResearchClaim {
  if (c.pendingObjection)
    return {
      ...c,
      status: 'open',
      uncertainty: 'Unverified contrary report. Retry the pending source check.',
    };
  const live = c.evidence.filter((e) => e.current);

  const literal = live.filter(
    (e) =>
      (!e.grade ||
        (!e.grade.signals.retracted &&
          e.grade.tier !== 'D' &&
          (!e.grade.signals.review || e.grade.signals.review.status === 'clear'))) &&
      e.stance === 'support' &&
      e.quoteHash === digest(c.text),
  );
  const confirmed =
    c.origin === 'quote' && !c.dependsOn?.length && new Set(literal.map(workKey)).size >= 2;
  const against = live.some(
    (e) =>
      e.stance === 'contradict' &&
      !e.grade?.signals.retracted &&
      (!confirmed ||
        (e.grade?.tier !== 'D' &&
          (!e.grade?.signals.review || e.grade.signals.review.status === 'clear'))),
  );
  const status = against
    ? 'contradicted'
    : confirmed
      ? 'confirmed'
      : live.length
        ? 'supported'
        : 'open';
  const uncertainty = {
    open: 'No current anchored evidence',
    supported: 'Needs independent literal corroboration',
    confirmed: 'Corroborated in this retrieval snapshot',
    contradicted: 'Contrary evidence remains unresolved',
  }[status];
  return { ...c, status, uncertainty };
}

export function revise(
  objectives: string[],
  previous: ResearchClaim[],
  proposals: Proposal[],
  passages: Passage[],
  round: number,
) {
  const rejected: string[] = [];
  const current = new Map(passages.map((p) => [workKey(p), p]));
  const claims = previous.map((c) => ({
    ...c,
    evidence: c.evidence.map((e) => {
      const p = current.get(workKey(e));
      return {
        ...e,
        current: p ? e.current && p.current && digest(p.text) === e.fingerprint : e.current,
      };
    }),
  }));
  for (const p of proposals) {
    const doc =
      Number.isInteger(p.citation) && p.citation > 0 ? passages.at(p.citation - 1) : undefined;
    const start = doc?.text.indexOf(p.quote) ?? -1;
    if (
      !doc?.current ||
      !Number.isInteger(p.objective) ||
      p.objective < 0 ||
      p.objective >= objectives.length ||
      start < 0 ||
      (p.stance === 'support' &&
        p.quote === p.claim &&
        !admissibleQuote(doc.text, start, start + p.quote.length)) ||
      doc.text.lastIndexOf(p.quote) !== start
    ) {
      rejected.push(
        'Evidence proposal rejected because the work, revision or exact passage could not be verified.',
      );
      continue;
    }
    const id = claimId(p.objective, p.claim);
    let c = claims.find((item) => item.id === id);
    if (!c) {
      c = {
        id,
        objective: p.objective,
        text: p.claim,
        origin: 'inference',
        status: 'open',
        uncertainty: '',
        evidence: [],
      };
      claims.push(c);
    }
    if (c.origin !== 'user' && p.claim === p.quote && p.stance === 'support') c.origin = 'quote';
    const e = anchor(doc, start, start + p.quote.length, p.stance);
    const old = c.evidence.findIndex((item) => item.id === e.id);
    if (old < 0) c.evidence.push(e);
    else if (!c.evidence.at(old)?.current) c.evidence.splice(old, 1, e);
  }
  for (const [i, text] of objectives.entries()) {
    if (!claims.some((c) => c.objective === i || c.alsoSupports?.includes(i)))
      claims.push({
        id: claimId(i, text),
        text,
        origin: 'inference',
        objective: i,
        status: 'open',
        uncertainty: '',
        evidence: [],
      });
  }
  const updated = claims
    .filter(
      (c) =>
        c.origin === 'user' ||
        c.evidence.length ||
        !claims.some((other) => other.objective === c.objective && other.evidence.length),
    )
    .map(assess);
  const changes: OutlineChange[] = [];
  const remaining: string[] = [];
  const coverage = objectives.map((text, i) => {
    const items = updated.filter((c) => c.objective === i || c.alsoSupports?.includes(i));
    const done = items.length > 0 && items.every((c) => c.status === 'confirmed');
    const conflict = items.some((c) => c.status === 'contradicted');
    const before = previous.filter((c) => c.objective === i || c.alsoSupports?.includes(i));
    const wasConfirmed = before.length > 0 && before.every((c) => c.status === 'confirmed');
    if (done !== wasConfirmed || conflict) {
      changes.push({
        round,
        objective: i,
        action: done ? 'retire' : wasConfirmed ? 'reopen' : 'narrow',
        reason: done
          ? 'All claims independently corroborated'
          : conflict
            ? 'Seek evidence resolving the contradiction'
            : 'Source changed or was withdrawn',
      });
    }
    if (!done) remaining.push(conflict ? `Resolve conflicting evidence for ${text}` : text);
    return done;
  });
  return { claims: updated, coverage, changes, remaining, rejected };
}
