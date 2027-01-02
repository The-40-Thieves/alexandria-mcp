import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  extractHtml,
  extractPdfOffThread,
  extractSource,
  resetExtractWorkerForTests,
} from './extract.ts';
import { checkHtmlBytes, checkHtmlTree, HTML_LIMITS } from './htmlLimits.ts';

void test('HTML budgets include decoded UTF-8 bytes, text nodes and DOM levels', async (t) => {
  t.after(resetExtractWorkerForTests);
  const atLimit = 'é'.repeat(HTML_LIMITS.bytes / 2);
  checkHtmlBytes(atLimit);
  await assert.rejects(extractSource(atLimit + 'x', { op: 'news' }), /byte limit/);
  await assert.rejects(extractHtml(atLimit + 'x', 'https://example.org', true), /byte limit/);
  const leaf = { childNodes: [] };
  const nodes = Array(HTML_LIMITS.nodes).fill(leaf);
  checkHtmlTree({ childNodes: nodes });
  nodes.push(leaf);
  assert.throws(() => checkHtmlTree({ childNodes: nodes }), /node limit/);
  const deep = '<div>'.repeat(HTML_LIMITS.depth + 1) + '</div>'.repeat(HTML_LIMITS.depth + 1);
  await assert.rejects(extractSource(deep, { op: 'ccel' }), /depth limit/);
  await assert.rejects(extractHtml(deep, 'https://example.org'), /depth limit/);
  assert.equal(await extractSource('<body>Still here</body>', { op: 'ccel' }), 'Still here');
});

void test('source worker returns typed results, including an absent pre and an empty page', async (t) => {
  t.after(resetExtractWorkerForTests);
  const html = '<body><nav>Menu</nav><main>Page</main></body>';
  assert.equal(await extractSource(html, { op: 'cervantes' }), 'Page');
  assert.equal(await extractSource(html, { op: 'classics' }), undefined);
  assert.equal(await extractSource('<pre>History</pre>', { op: 'classics' }), 'History');
  assert.equal(await extractSource('', { op: 'marxists' }), '');
  assert.equal((await extractSource('<title>Title</title>', { op: 'runeberg' })).title, 'Title');
  const catalog =
    '<li typeof="schema:Book"><p>intro</p><p><a href="/ebooks/item">Novel</a></p><p class="author"><a>Writer</a></p></li>';
  const [book] = await extractSource(catalog, { op: 'catalog', limit: 1 });
  assert.equal(book.title, 'Novel');
  assert.deepEqual(book.authors, ['Writer']);
  assert.equal(
    (await extractSource('<title>Book</title><body>Pages</body>', { op: 'ebook', bookId: 'item' }))
      .text,
    'Pages',
  );
  assert.equal(
    (
      await extractSource(
        '<div class="current-events-main"><span class="bday">Monday</span><div class="current-events-content">News</div></div>',
        { op: 'news' },
      )
    )[0].text,
    'News',
  );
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
    extractSource('<title>A</title>', { op: 'news' }),
    /timed out after 10000ms/,
  );
  const queued = assert.rejects(extractHtml('<body>B</body>', url), /timed out/);
  t.mock.timers.tick(10000);
  t.mock.timers.reset();
  await Promise.all([expired, queued]);
  assert.equal((await document).pages.length, 2);
  assert.equal(await extractSource('<body>Recovered</body>', { op: 'ccel' }), 'Recovered');
});
