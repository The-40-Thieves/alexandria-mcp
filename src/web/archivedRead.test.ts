import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { requestContext } from '../utils/http.ts';
import { archivedRead } from './archivedRead.ts';

void test('isolated dated read returns only exact eligible WARC text and fails closed', async (t) => {
  const old = process.env.ALEXANDRIA_OPEN_WEB;
  t.after(() => {
    if (old === undefined) delete process.env.ALEXANDRIA_OPEN_WEB;
    else process.env.ALEXANDRIA_OPEN_WEB = old;
  });
  process.env.ALEXANDRIA_OPEN_WEB = '1';
  const page = 'https://example.com/';
  const read = (cutoff = '2026-12-15T00:00:00Z') => archivedRead(page, cutoff, 'CC-MAIN-2026-51');
  let mismatch = false;
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    seen.push(url);
    const warc = gzipSync(
      'WARC/1.0\r\nWARC-Type: response\r\nWARC-Target-URI: ' +
        (mismatch ? 'wrong' : page) +
        '\r\nWARC-Date: 2026-12-14T00:00:00Z\r\nWARC-Payload-Digest: sha1:TEST\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<p>Stored version.</p>',
    );
    const cdx = gzipSync(
      'com,example)/ 20261214000000 ' +
        JSON.stringify({
          url: page,
          status: 200,
          digest: 'TEST',
          offset: 0,
          length: warc.length,
          filename: 'crawl-data/CC-MAIN-2026-51/segments/12.1/warc/CC-MAIN-1.warc.gz',
        }) +
        '\n',
    );
    const cluster = Buffer.from(
      (
        'a)/ 20261201000000\tcdx-00000.gz\t0\t' +
        cdx.length +
        '\t1\nz)/ 20261202000000\tcdx-00000.gz\t0\t1\t2\n'
      ).padEnd(4096),
    );
    const data = url.endsWith('idx') ? cluster : url.endsWith('warc.gz') ? warc : cdx;
    const range = new Headers(init.headers).get('range');
    assert.equal(range, 'bytes=0-' + (data.length - 1));
    return new Response(new Uint8Array(data), {
      status: 206,
      headers: {
        'content-length': String(data.length),
        'content-range': 'bytes 0-' + (data.length - 1) + '/' + data.length,
      },
    });
  });
  await assert.rejects(
    requestContext.run({ publicHttp: true }, () => read()),
    /local stdio/,
  );
  await assert.rejects(
    archivedRead(page + '?token=private', '2026-12-15T00:00:00Z', 'CC-MAIN-2026-51'),
  );
  assert.equal(seen.length, 0);
  const hit = await read();
  assert.ok('text' in hit && hit.text === 'Stored version.');
  assert.equal(hit.archive.snapshotAt, '2026-12-14T00:00:00Z');
  const gap = await read('2026-12-13T00:00:00Z');
  assert.equal(gap.archive.available, false);
  assert.equal('text' in gap, false);
  mismatch = true;
  await assert.rejects(read(), /mismatched/);
  assert.ok(seen.every((url) => new URL(url).hostname === 'data.commoncrawl.org'));
});
