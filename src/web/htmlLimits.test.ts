import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  extractHtml,
  extractPdfOffThread,
  extractSource,
  resetExtractWorkerForTests,
} from './extract.ts';
import { checkHtmlBytes, checkHtmlTree, EXTRACTION_LIMITS } from './htmlLimits.ts';

void test('HTML budgets include decoded UTF-8 bytes, text nodes and DOM levels', async (t) => {
  t.after(resetExtractWorkerForTests);
  const atLimit = 'é'.repeat(EXTRACTION_LIMITS.bytes / 2);
  checkHtmlBytes(atLimit);
  await assert.rejects(extractSource(atLimit + 'x', { op: 'news' }), /byte limit/);
  await assert.rejects(extractHtml(atLimit + 'x', 'https://example.org', true), /byte limit/);
  const leaf = { childNodes: [] };
  const nodes = Array(EXTRACTION_LIMITS.nodes).fill(leaf);
  checkHtmlTree({ childNodes: nodes });
  nodes.push(leaf);
  assert.throws(() => {
    checkHtmlTree({ childNodes: nodes });
  }, /node limit/);
  const deep =
    '<div>'.repeat(EXTRACTION_LIMITS.depth + 1) + '</div>'.repeat(EXTRACTION_LIMITS.depth + 1);
  await assert.rejects(extractSource(deep, { op: 'ccel' }), /depth limit/);
  await assert.rejects(extractHtml(deep, 'https://example.org'), /depth limit/);
  assert.equal(await extractSource('<body>Still here</body>', { op: 'ccel' }), 'Still here');
});

void test('source worker returns typed results, including an absent pre and an empty page', async (t) => {
  t.after(resetExtractWorkerForTests);
  const page = readFileSync('eval/fixtures/web/source-adapter.html', 'utf8');
  assert.equal(await extractSource(page, { op: 'cervantes' }), 'Page');
  assert.equal(await extractSource('', { op: 'classics' }), undefined);
  assert.equal(await extractSource(page, { op: 'classics' }), 'History');
  assert.equal(await extractSource('', { op: 'marxists' }), '');
  assert.equal((await extractSource(page, { op: 'runeberg' })).title, 'Title');
  const [item] = await extractSource(page, { op: 'catalog', limit: 1 });
  assert.equal(item.title, 'Novel');
  assert.deepEqual(item.authors, ['Writer']);
  const book = await extractSource(readFileSync('eval/fixtures/standardebooks-read.html', 'utf8'), {
    op: 'ebook',
    bookId: 'item',
  });
  assert.equal(book.title, 'Indian Fairy Tales');
  assert.ok(book.text.includes('Joseph Jacobs'));
  const sections = await extractSource(
    readFileSync('eval/fixtures/wikicurrent-portal.html', 'utf8'),
    { op: 'news' },
  );
  assert.equal(sections[0].date, '2026-09-01');
});

void test('HTML deadline terminates pending HTML jobs without cancelling PDF extraction', async (t) => {
  t.after(resetExtractWorkerForTests);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const url = 'https://example.org/fixture';
  const document = extractPdfOffThread(
    new Uint8Array(readFileSync('eval/fixtures/sample.pdf')),
    url,
  );
  const expired = assert.rejects(
    extractSource(readFileSync('eval/fixtures/wikicurrent-portal.html', 'utf8'), { op: 'news' }),
    /timed out after 10000ms/,
  );
  const queued = assert.rejects(
    extractHtml(readFileSync('eval/fixtures/web/article.html', 'utf8'), url),
    /timed out/,
  );
  t.mock.timers.tick(10000);
  t.mock.timers.reset();
  await Promise.all([expired, queued]);
  assert.equal((await document).pages.length, 2);
  assert.equal(
    await extractSource(readFileSync('eval/fixtures/web/source-adapter.html', 'utf8'), {
      op: 'classics',
    }),
    'History',
  );
});
