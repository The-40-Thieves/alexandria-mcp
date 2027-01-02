import assert from 'node:assert/strict';
import test from 'node:test';
import { type Passage, type Proposal, revise } from './researchClaims.ts';

const fact = 'Birch recorded 10 units.';
const passage = (work: string, text = fact): Passage => ({
  source: 'journal',
  work,
  text,
  current: true,
  observed: new Date(0).toISOString(),
});
const proposal = (
  citation: number,
  quote = fact,
  stance: Proposal['stance'] = 'support',
): Proposal => ({ claim: fact, citation, quote, stance, objective: 0 });
void test('only corroborated current claims retire an objective and a contradiction reopens it', () => {
  const docs = [passage('a'), passage('b')];
  const first = revise(['measurement'], [], [proposal(1)], docs, 1);
  assert.equal(first.claims[0].status, 'supported');
  const confirmed = revise(['measurement'], first.claims, [proposal(2)], docs, 2);
  assert.deepEqual(confirmed.coverage, [true]);
  assert.equal(confirmed.changes[0].action, 'retire');
  docs.push(passage('c', 'Birch reported 7 units.'));
  const conflict = revise(
    ['measurement'],
    confirmed.claims,
    [proposal(3, docs[2].text, 'contradict')],
    docs,
    3,
  );
  assert.equal(conflict.claims[0].status, 'contradicted');
  assert.equal(conflict.changes[0].action, 'reopen');
  assert.match(conflict.remaining[0], /conflicting/);
  assert.equal(conflict.claims[0].evidence.length, 3);
  assert.equal(revise(['measurement'], conflict.claims, [], docs, 4).coverage[0], false);
  docs[2].current = false;
  const resolved = revise(['measurement'], conflict.claims, [], docs, 5);
  assert.equal(resolved.coverage[0], true);
  docs[1].text = 'An amended finding.';
  assert.equal(revise(['measurement'], resolved.claims, [], docs, 6).coverage[0], false);
});
void test('missing, ambiguous and fabricated anchors and reused work IDs never confirm', () => {
  const docs = [passage('a'), passage('b', fact + fact)];
  const result = revise(
    ['measurement', 'unanswered'],
    [],
    [proposal(1), proposal(1), proposal(2), proposal(3), proposal(1, 'not present')],
    docs,
    1,
  );
  assert.deepEqual(result.coverage, [false, false]);
  assert.equal(result.rejected.length, 3);
  assert.equal(result.claims[1].status, 'open');
  assert.equal(result.claims[0].evidence.length, 1);
});

void test('low trust dissent remains visible without overturning independent corroboration', () => {
  const docs = [passage('a'), passage('b'), passage('c', 'Birch recorded 7 units.')];
  docs[2].grade = { tier: 'D', signals: { sourceTier: 4, fullTextVerified: false } };
  const clean = revise(['measurement'], [], [proposal(1), proposal(2)], docs, 1);
  const conflict = revise(
    ['measurement'],
    clean.claims,
    [proposal(3, docs[2].text, 'contradict')],
    docs,
    2,
  );
  assert.equal(clean.claims[0].status, 'confirmed');
  assert.equal(conflict.claims[0].status, 'confirmed');
  assert.equal(conflict.claims[0].evidence[2].stance, 'contradict');
  const derived = revise(
    ['measurement'],
    [{ ...conflict.claims[0], dependsOn: ['unconfirmed'] }],
    [],
    docs,
    3,
  );
  assert.notEqual(derived.claims[0].status, 'confirmed');
});
