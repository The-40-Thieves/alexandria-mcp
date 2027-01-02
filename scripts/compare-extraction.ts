import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { runExtraction, runPdfExtraction } from '../src/web/extractWorker.ts';

const gold =
  'Birch field observations document honeybee communication through waggle dances. The angle indicates direction and the duration encodes distance. Researchers recorded flight paths in gardens, orchards and forests. Worker bees returned to the hive with nectar after successful foraging.';
const html =
  '<html><head><title>Study</title></head><body><nav>Promotions</nav><article>' +
  `<p>${gold}</p>`.repeat(6) +
  '</article><footer>Advertising</footer></body></html>';
const url = 'https://example.org/article';
const vocab = (t: string) => new Set(t.toLowerCase().match(/[a-z]+/g));
const expected = vocab(gold);
async function measure(name: string, extract: (html: string) => string | Promise<string>) {
  const samples = [];
  let text = '';
  const cpu = process.cpuUsage();
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    text = await extract(html);
    samples.push(performance.now() - start);
  }
  const elapsed = process.cpuUsage(cpu);
  const got = vocab(text);
  const shared = [...expected].filter((w) => got.has(w)).length;
  console.log(name, {
    recall: shared / expected.size,
    precision: shared / (got.size || 1),
    medianMs: samples.sort((a, b) => a - b)[2],
    cpuMs: (elapsed.user + elapsed.system) / 1000,
    empty: (await extract('<html></html>')).length,
  });
  return text;
}
console.log(process.version, cpus()[0].model);
await measure(
  'readability',
  (h) => new Readability(parseHTML(h).document as unknown as Document).parse()?.textContent ?? '',
);
await measure('defuddle', async (h) => (await runExtraction(h, url)).text);
// Optional benchmark artifacts are built locally for the host platform.
const binary = new URL('../native/alexandria_web.node', import.meta.url);
const moduleFile = new URL('../native/alexandria_web.wasm', import.meta.url);
assert.ok(existsSync(binary) && existsSync(moduleFile), 'Build the native and WASM readers first');
const native = createRequire(import.meta.url)(fileURLToPath(binary));
const a = await measure('native', native.article);
const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(moduleFile)))
  .exports as unknown as {
  memory: WebAssembly.Memory;
  reserve: (n: number) => number;
  extract: () => number;
  result: () => number;
};
function extractWasm(h: string) {
  const bytes = Buffer.from(h);
  if (bytes.length > 4194304) throw Error('oversized');
  const start = wasm.reserve(bytes.length);
  new Uint8Array(wasm.memory.buffer, start, bytes.length).set(bytes);
  const n = wasm.extract();
  return Buffer.from(wasm.memory.buffer, wasm.result(), n).toString();
}
const b = await measure('wasm', extractWasm);
if (a !== b) throw Error('Parity failed');
// Test Unicode offsets on the actual native and WebAssembly HTML readers.
const unicode = '<article><p>São Paulo — 知識 🌍</p><p>Résumé &amp; naïve</p></article>';
const nativeText = native.article(unicode);
const wasmText = extractWasm(unicode);
assert.equal(nativeText, wasmText);
const spans = ['São Paulo', '知識', '🌍', 'Résumé', 'naïve'].map((term) => {
  const start = nativeText.indexOf(term);
  assert.ok(start >= 0);
  const end = start + term.length;
  assert.equal(wasmText.slice(start, end), term);
  return [start, end];
});
console.log('native/wasm UTF-16 spans', spans);

const pdf = readFileSync('eval/fixtures/sample.pdf');
const cpu = process.cpuUsage();
const out = await runPdfExtraction(Uint8Array.from(pdf), url);
console.log(
  'unpdf',
  out.pages.length,
  out.text.includes('page one') && out.text.indexOf('page one') < out.text.indexOf('page two'),
  process.cpuUsage(cpu),
);
