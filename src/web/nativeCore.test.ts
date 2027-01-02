import assert from 'node:assert/strict';
import test from 'node:test';
import { fastArticle, rankWeb } from './nativeCore.ts';

void test('native and WASM fallback order, bounded web IDs and deduplication', () => {
  const body = 'chapter '.repeat(100);
  assert.equal(
    fastArticle(
      'fixture',
      () => ({ article: () => body, rank: () => [] }),
      () => {
        throw Error('unused');
      },
    )?.tier,
    'native',
  );
  const unavailable = () => {
    throw Error('missing');
  };
  assert.equal(fastArticle('fixture', unavailable, () => body)?.tier, 'wasm');
  assert.equal(fastArticle('fixture', unavailable, unavailable), undefined);
  const rows = ['https://example.org/a', 'https://example.org/a#heading', 'file:///private'].map(
    (id) => ({ id, title: id, source: 'searxng', authors: [], hasFullText: false }),
  );
  assert.equal(rankWeb('fixture', rows, unavailable).length, 1);
});
