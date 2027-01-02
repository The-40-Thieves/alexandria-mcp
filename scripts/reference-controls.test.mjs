import assert from 'node:assert/strict';
import test from 'node:test';
import { controls, delta, score } from './reference-controls.mjs';

const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const input = controls(titles);
test('reference pairs rotate DOIs without changing the printed titles', () => {
  assert.equal(input.length, 25);
  assert.equal(new Set(input.map((r) => r.text)).size, 25);
  for (let i = 0; i < 6; i++) {
    const conflict = input[12 + i];
    assert.equal(conflict.title, titles[i]);
    assert.ok(conflict.text.endsWith(input[(i + 1) % 6].text));
  }
});
test('a candidate does not validate a mismatched DOI or a fabricated citation', () => {
  const rows = input.map((r) => ({
    work: { title: r.title },
    identifiers: [{ status: r.kind === 'conflict' ? 'mismatch' : 'match' }],
  }));
  const scored = score(rows, input);
  assert.equal(scored.filter((r) => r.exactPositive).length, 12);
  assert.equal(scored.filter((r) => r.flagged).length, 6);
  assert.equal(scored[18].exactPositive, false);
  assert.throws(() => score(rows.slice(1), input));
});
test('do not invent a price when the allowance endpoint is absent or resets', () => {
  assert.equal(delta(null, null), null);
  assert.equal(delta({ used: 0.12, reset: 'a' }, { used: 0.121, reset: 'b' }), null);
  assert.equal(delta({ used: 0.12, reset: 'a' }, { used: 0.121, reset: 'a' }), 0.001);
});
