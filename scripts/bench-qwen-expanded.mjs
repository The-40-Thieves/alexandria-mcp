// Replay only. No network, subprocess, model weights or output writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) =>
  readFileSync(new URL(`../eval/fixtures/${name}.json`, import.meta.url), 'utf8');

import { createHash } from 'node:crypto';

const archive = JSON.parse(read('qwen-verifier-expanded'));
// The original scope file ended with one CRLF after LF-delimited JSON.
// Reconstruct those bytes after Git normalizes line endings on checkout.
function hash(name) {
  const lf = read(name).replaceAll('\r\n', '\n');
  const bytes = name === 'qwen-verifier-scope' ? lf.replace(/\n$/, '\r\n') : lf;
  return createHash('sha256').update(bytes).digest('hex');
}
assert.equal(hash('qwen-verifier-labels'), archive.labelFileSha256);
assert.equal(hash('qwen-verifier-scope'), archive.scopeRegression.inputSha256);
assert.equal(archive.pairs.length, 238);
assert.equal(archive.scopeRegression.rows.length, 96);
function summarize(rows, method) {
  return Object.fromEntries(
    ['original', 'swap', 'faithful', 'overstated'].map((kind) => {
      const batch = rows.filter((r) => r.kind === kind);
      const positives = batch.filter((r) => r.gold);
      const negatives = batch.filter((r) => !r.gold);
      return [
        kind,
        {
          supported: positives.length,
          rejected: positives.filter((r) => !r[method].approved).length,
          unsupported: negatives.length,
          missed: negatives.filter((r) => r[method].approved).length,
          reviewed: batch.filter((r) => r[method].gpu).length,
          medianMs: batch.map((r) => r[method].ms).sort((a, b) => a - b)[
            Math.floor(batch.length / 2)
          ],
        },
      ];
    }),
  );
}
for (const method of ['before', 'after']) {
  const result = summarize(archive.pairs, method);
  assert.deepEqual(result, archive[method]);
  const scope = archive.scopeRegression.rows;
  for (const row of scope) assert.equal(typeof row[method], 'boolean');
  console.log(
    'Archived decisions',
    method,
    result,
    'scope errors',
    scope.filter((r) => r[method] !== (r.kind === 'faithful')).length,
  );
}
