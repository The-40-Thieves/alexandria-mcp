import { createHash } from 'node:crypto';

export function stableId(id: string) {
  return createHash('sha256')
    .update('alex-eval-v1:' + id)
    .digest('hex');
}
export function split(id: string) {
  return parseInt(stableId(id).slice(0, 8), 16) % 3 === 0 ? 'dev' : 'held';
}
export function mean(xs: number[]) {
  if (!xs.length) throw Error('Empty sample');
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
export function percentile(xs: number[], p: number) {
  if (!xs.length) throw Error('Empty sample');
  return [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * p) - 1)];
}
export function metrics(ids: string[], required: string[]) {
  const relevant = new Set(required);
  if (!relevant.size) throw Error('Missing relevance judgments');
  const top = [...new Set(ids)].slice(0, 10);
  const gain = (i: number) => 1 / Math.log2(i + 2);
  const dcg = top.reduce((s, id, i) => s + (relevant.has(id) ? gain(i) : 0), 0);
  const ideal = Array.from(relevant)
    .slice(0, 10)
    .reduce((s, _, i) => s + gain(i), 0);
  return {
    recall5: top.slice(0, 5).filter((id) => relevant.has(id)).length / relevant.size,
    ndcg10: dcg / ideal,
  };
}

// Pair by query before resampling to preserve between-arm correlation.
export function paired(deltas: number[]) {
  let seed = 7919;
  const next = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const delta = mean(deltas);
  let extreme = 0;
  const boot = Array.from({ length: 5000 }, () => {
    const perm = mean(deltas.map((x) => (next() < 0.5 ? x : -x)));
    if (Math.abs(perm) >= Math.abs(delta)) extreme++;
    return mean(deltas.map(() => deltas[Math.floor(next() * deltas.length)]));
  });
  return {
    delta,
    ci95: [percentile(boot, 0.025), percentile(boot, 0.975)],
    twoSidedP: (extreme + 1) / 5001,
  };
}
export function wilson(k: number, n: number) {
  if (!n) return null;
  const z = 1.96,
    p = k / n,
    scale = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / scale;
  const radius = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / scale;
  return [Math.max(0, mid - radius), Math.min(1, mid + radius)];
}

export interface Decision {
  work: string;
  kind: string;
  truth: boolean;
  approved: boolean;
  joint: boolean;
  confidence: number;
}
export function review(rows: Decision[], threshold: number) {
  const accepted = rows.filter((r) => r.joint);
  const flags = accepted.filter((r) => r.confidence < threshold);
  const missed = accepted.filter((r) => !r.truth);
  const control = accepted
    .filter((r) => r.confidence >= threshold)
    .sort((a, b) => stableId(a.work).localeCompare(stableId(b.work)))
    .slice(0, 10);
  return {
    n: rows.length,
    supported: rows.filter((r) => r.truth).length,
    falseRejections: rows.filter((r) => r.truth && !r.approved).length,
    unsupportedApprovals: rows.filter((r) => !r.truth && r.approved).length,
    agreementApprovals: accepted.length,
    missed: missed.length,
    missRate95: wilson(missed.length, accepted.length),
    review: flags.length,
    missesFlagged: flags.filter((r) => !r.truth).length,
    goodFlagged: flags.filter((r) => r.truth).length,
    unflaggedSample: control.map((r) => stableId(r.work).slice(0, 16)),
    sampleMisses: control.filter((r) => !r.truth).length,
    sampleMissRate95: wilson(control.filter((r) => !r.truth).length, control.length),
  };
}
export function calibrate(dev: Decision[]) {
  if (dev.some((r) => split(r.work) !== 'dev')) throw Error('Holdout leakage');
  // Compare candidate operating points subject to a one-third development review budget.
  const points = [0, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95].map((threshold) => ({
    threshold,
    ...review(dev, threshold),
  }));
  return points
    .filter((p) => p.review <= Math.floor(p.agreementApprovals / 3))
    .sort((a, b) => b.missesFlagged - a.missesFlagged || a.review - b.review)[0].threshold;
}
