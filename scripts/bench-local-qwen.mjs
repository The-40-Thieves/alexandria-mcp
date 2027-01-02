// Replay only. No network, subprocess, model weights or output writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) =>
  readFileSync(new URL(`../eval/fixtures/${name}.json`, import.meta.url), 'utf8');

const holdout = process.argv.includes('--holdout');
const { rows, summary, sha256 } = JSON.parse(read('local-qwen-research'))[
  holdout ? 'holdout' : 'development'
];
assert.equal(rows.length, holdout ? 44 : 48);
assert.equal(
  sha256,
  holdout
    ? '9d8058056a855aeab51f864154e645b1afa3a500941f19d6063c0910decf6224'
    : '28309687bf5ef8393234e18a0cab9989d921364148a2fe31344a516f8f36da61',
);
for (const policy of ['small', 'legacy3B', 'paired3B', 'binary9B', 'paired9B']) {
  const groups = { good: [], overstatements: [], swaps: [] };
  for (const row of rows) {
    assert.equal(typeof row[policy], 'boolean');
    groups[row.kind === 'swap' ? 'swaps' : row.supported ? 'good' : 'overstatements'].push(
      row[policy],
    );
  }
  for (const [name, values] of Object.entries(groups))
    assert.deepEqual(
      [values.filter(Boolean).length, values.length],
      summary[policy][name],
      `${policy} ${name}`,
    );
}
console.log('Archived decisions verified', rows.length, summary.paired9B);
