import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type Row = {
  id: string;
  calls: number;
  chat: number;
  tokens: number;
  coverage: number;
  resolved: number;
  ms: number;
  usd: number;
};
const before: Row[] = JSON.parse(
  readFileSync('eval/fixtures/research-control-v1.json', 'utf8'),
).rows;
const after: Row[] = JSON.parse(
  readFileSync('eval/fixtures/research-compact-v1.json', 'utf8'),
).rows;
assert.deepEqual(
  before.map((r) => r.id),
  after.map((r) => r.id),
);
let seed = 1164;
const pick = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 4294967296) * before.length);
};
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
for (const field of ['calls', 'chat', 'tokens', 'coverage', 'resolved', 'ms', 'usd'] as const) {
  const delta = before.map((r, i) => after[i][field] - r[field]);
  const boot = Array.from(
    { length: 10000 },
    () => sum(delta.map(() => delta[pick()])) / delta.length,
  ).sort((a, b) => a - b);
  console.log(
    field,
    JSON.stringify({
      beforeTotal: sum(before.map((r) => r[field])),
      afterTotal: sum(after.map((r) => r[field])),
      meanDelta: sum(delta) / delta.length,
      paired95: [boot[249], boot[9749]],
    }),
  );
}
