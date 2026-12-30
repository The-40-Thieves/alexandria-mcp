export type Trial = {
  split: string;
  topic: string;
  work: string;
  cited: string;
  kind: string;
  claim: string;
  passage: string;
  gold: boolean;
  score: number;
  ms: number;
  verifyMs: number;
};
export function cutoff(rows: Trial[], alpha = 0.1) {
  if (!(alpha > 0 && alpha < 1)) throw new Error('Invalid risk');
  const scores = rows
    .filter((r) => r.split === 'calibration' && r.kind === 'swap' && !r.gold)
    .map((r) => r.score)
    .sort((a, b) => a - b);
  if (!scores.length || scores.some((x) => !(x >= 0 && x <= 1)))
    throw new Error('Invalid calibration');
  const rank = Math.ceil((scores.length + 1) * (1 - alpha));
  return {
    alpha,
    n: scores.length,
    rank,
    threshold: scores[rank - 1] ?? 1,
    bound: 1 - rank / (scores.length + 1),
  };
}
function interval(n: number, k: number) {
  if (!n) return null;
  const z = 1.96,
    p = k / n,
    m = 1 + (z * z) / n,
    a = (p + (z * z) / (2 * n)) / m,
    b = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / m;
  return { n, k, rate: p, interval: [Math.max(0, a - b), Math.min(1, a + b)] };
}
export function summary(rows: Trial[]) {
  const guard = cutoff(rows);
  const seen = new Map<string, string>();
  for (const row of rows) {
    for (const id of [row.work, row.cited, row.topic]) {
      if (seen.has(id) && seen.get(id) !== row.split) throw Error('Split overlap');
      seen.set(id, row.split);
    }
    if (!(row.score >= 0 && row.score <= 1)) throw Error('Invalid score');
  }
  const metrics = (rs: Trial[]) => {
    const neg = rs.filter((r) => !r.gold),
      pos = rs.filter((r) => r.gold),
      pass = rs.filter((r) => r.score > guard.threshold);
    const misses = neg.filter((r) => r.score > guard.threshold),
      falseFlags = pos.filter((r) => r.score <= guard.threshold);
    return {
      misses: interval(neg.length, misses.length),
      falseFlags: interval(pos.length, falseFlags.length),
      precision: interval(pass.length, pass.length - misses.length),
      accuracy: interval(rs.length, rs.length - misses.length - falseFlags.length),
      abstained: rs.length - pass.length,
      failures: [...misses, ...falseFlags].map((r) => ({
        work: r.work,
        cited: r.cited,
        kind: r.kind,
        span: [0, r.passage.length],
        score: r.score,
      })),
    };
  };
  const held = rows.filter((r) => r.split === 'test');
  const test = metrics(held.filter((r) => r.kind === 'swap'));
  return {
    guard,
    test,
    targetMet: test.misses !== null && test.misses.rate <= guard.alpha,
    originals: metrics(held.filter((r) => r.kind === 'original')),
    combined: metrics(held),
    shift: metrics(rows.filter((r) => r.split === 'shift')),
    costUSD: 0,
  };
}
