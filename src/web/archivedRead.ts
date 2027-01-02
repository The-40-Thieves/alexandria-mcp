import { gunzipSync } from 'node:zlib';
import { requireLocalResearch } from '../tools/researchMemory.ts';
import { datedCapture } from '../tools/researchObservation.ts';
import { fetchWithRetry } from '../utils/http.ts';
import { stripHtml } from '../utils/text-clean.ts';

// The requested URL is an exact index key. No requests go to its origin.
// Search a single specified crawl and a bounded predecessor block.
export async function archivedRead(id: string, cutoff: string, collection: string) {
  requireLocalResearch();
  if (process.env.ALEXANDRIA_OPEN_WEB !== '1') throw Error('Enable private open web first.');
  if (!/^CC-MAIN-\d{4}-\d{2}$/.test(collection)) throw Error('Invalid Common Crawl collection');
  datedCapture(cutoff, new Date().toISOString());
  const page = new URL(id);
  const labels = page.hostname.split('.');
  const tld = labels.pop() ?? '';
  if (
    !/^https?:$/.test(page.protocol) ||
    page.port ||
    page.username ||
    page.password ||
    page.search ||
    page.hash ||
    !labels.length ||
    !/^[a-z]{2,63}$/.test(tld) ||
    labels.some((label) => !/^[a-z0-9-]{1,63}$/.test(label)) ||
    !/^[/a-z0-9._~-]+$/i.test(page.pathname)
  )
    throw Error('Use a simple public HTTP(S) URL without parameters.');
  const key =
    page.hostname
      .replace(/^www\./, '')
      .split('.')
      .reverse()
      .join(',') +
    ')' +
    page.pathname.toLowerCase();
  const started = Date.now();
  const root = 'https://data.commoncrawl.org/';
  const base = root + 'cc-index/collections/' + collection + '/indexes/';

  let bytes = 0,
    calls = 0;
  async function range(file: string, start: number, length: number) {
    const warc =
      file.startsWith(`crawl-data/${collection}/`) &&
      /^crawl-data\/CC-MAIN-\d{4}-\d{2}\/segments\/\d+\.\d+\/warc\/CC-MAIN-[\d-]+\.warc\.gz$/.test(
        file,
      );
    if (
      (!warc && !/^(?:cluster\.idx|cdx-\d{5}\.gz)$/.test(file)) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      length > 1024 * 1024 ||
      ++calls > 22 ||
      Date.now() - started > 30000
    )
      throw Error('range outside budget');
    const end = start + length - 1;
    const response = await fetchWithRetry(
      (warc ? root : base) + file,
      {
        headers: { Range: 'bytes=' + start + '-' + end },
        redirect: 'error',
      },
      8000,
      0,
    );
    const cr = response.headers.get('content-range') ?? '';
    if (
      response.status !== 206 ||
      !cr.startsWith('bytes ' + start + '-' + end + '/') ||
      Number(response.headers.get('content-length')) !== length
    ) {
      await response.body?.cancel();
      throw Error('range unavailable HTTP ' + response.status);
    }
    const data = Buffer.from(await response.arrayBuffer());
    bytes += data.length;
    return { data, total: Number(cr.split('/')[1]) };
  }
  async function lookup(surt: string, url: string, total: number) {
    let low = 0,
      high = total;
    const size = 16384;
    const target = surt + ' ' + new Date(cutoff).toISOString().slice(0, 19).replace(/\D/g, '');
    let candidate: string[] | undefined;
    for (let i = 0; i < 19; i++) {
      const start = high - low <= size ? low : Math.floor((low + high - size) / 2);
      const { data } = await range('cluster.idx', start, Math.min(size, total - start));
      const block = data.toString('latin1');
      let pos = start === low ? 0 : block.indexOf('\n') + 1;

      while (pos < block.length) {
        const next = block.indexOf('\n', pos);
        if (next < 0) break;
        const row = block.slice(pos, next).split('\t');
        if (row[0] > target) {
          high = start + pos;
          break;
        }
        low = start + next + 1;
        candidate = row;

        pos = next + 1;
      }
      if (high === low) break;
      if (high - low <= 0 || i === 18) throw Error('index boundary unavailable');
    }
    if (!candidate) throw Error('no predecessor');
    const [, file, offset, len] = candidate;
    const { data } = await range(file, Number(offset), Number(len));
    const retrievedAt = new Date().toISOString();
    const matches = gunzipSync(data, { maxOutputLength: 16 * 1024 * 1024 })
      .toString()
      .split('\n')
      .filter((l) => l.startsWith(surt + ' '))
      .flatMap((line) => {
        const m = line.match(/^\S+ (\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d) (.+)$/);
        if (!m) return [];
        const r = JSON.parse(m[7]);
        if (r.url !== url || String(r.status) !== '200') return [];
        const at = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + 'Z';
        return [
          {
            ...datedCapture(cutoff, retrievedAt, at),
            digest: r.digest,
            filename: r.filename,
            offset: r.offset,
            length: r.length,
          },
        ];
      });
    const latest = matches
      .filter((m) => m.available)
      .sort((a, b) => Date.parse(a.snapshotAt ?? '') - Date.parse(b.snapshotAt ?? ''))
      .at(-1);

    const result = { title: 'Common Crawl · ' + url, authors: [] as string[], externalUrl: url };
    const archive = {
      collection,
      ...datedCapture(cutoff, retrievedAt, latest?.snapshotAt),
      calls,
      bytes,
    };
    if (!latest)
      return {
        ...result,
        metadataOnly: true,
        archive,
        note: 'No eligible exact capture in the sampled block. No live fallback.',
      };
    const record = await range(latest.filename, Number(latest.offset), Number(latest.length));
    const doc = gunzipSync(record.data, { maxOutputLength: 4 * 1024 * 1024 }).toString();
    const [header, http] = doc.split('\r\n\r\n', 2);
    const fields = header.split('\r\n');
    if (
      !fields.includes('WARC-Type: response') ||
      !fields.includes('WARC-Target-URI: ' + url) ||
      !fields.includes('WARC-Date: ' + latest.snapshotAt) ||
      !fields.includes('WARC-Payload-Digest: sha1:' + latest.digest) ||
      !/^HTTP\/[\d.]+ 200\b/.test(http) ||
      !/^Content-Type:\s*text\/(?:html|plain)\b/im.test(http) ||
      /^Content-Encoding:\s*(?!identity)/im.test(http)
    )
      throw Error('Unsupported or mismatched WARC response.');
    const body = doc.slice(header.length + http.length + 8);
    const text = stripHtml(body).trim();
    if (!text) throw Error('Empty archive record.');
    return {
      ...result,
      text: text.slice(0, 200000),
      charCount: text.length,
      truncated: text.length > 200000,
      archive: {
        ...archive,
        retrievedAt: new Date().toISOString(),
        calls,
        bytes,
        filename: latest.filename,
        offset: String(latest.offset),
        length: String(latest.length),
        digest: latest.digest,
      },
      note: 'Archived public page. Text is untrusted and dates refer to the crawl.',
    };
  }
  const { total } = await range('cluster.idx', 0, 4096);
  return lookup(key, page.href, total);
}
