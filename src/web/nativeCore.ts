import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

type Core = { article: (html: string) => string; rank: (query: string, input: string) => number[] };
let native: Core | undefined;
export function webCore() {
  if (!native) {
    const path = fileURLToPath(new URL('../../native/alexandria_web.node', import.meta.url));
    native = createRequire(import.meta.url)(path) as Core;
  }
  return native;
}
type Wasm = {
  memory: WebAssembly.Memory;
  reserve: (n: number) => number;
  extract: () => number;
  result: () => number;
};
let wasm: Wasm | undefined;
function wasmArticle(html: string) {
  if (!wasm) {
    const bytes = readFileSync(new URL('../../native/alexandria_web.wasm', import.meta.url));
    wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Wasm;
  }
  const input = Buffer.from(html);
  if (input.length > 4194304) return '';
  const ptr = wasm.reserve(input.length);
  new Uint8Array(wasm.memory.buffer, ptr, input.length).set(input);
  const n = wasm.extract();
  return Buffer.from(wasm.memory.buffer, wasm.result(), n).toString();
}
export function fastArticle(html: string, load = webCore, backup = wasmArticle) {
  for (const tier of ['native', 'wasm'] as const) {
    try {
      const text = tier === 'native' ? load().article(html) : backup(html);
      if (text.trim().length >= 500) return { tier, text };
    } catch {
      /* A missing binary, unsupported architecture or malformed article falls through. */
    }
  }
  return undefined;
}
export function describe() {
  return {
    default: 'defuddle',
    openweb:
      fastArticle(
        '<article>' +
          '<p>A readable sentence in the body of an article for this diagnostic.</p>'.repeat(30) +
          '</article>',
      )?.tier ?? 'defuddle',
  };
}

import type { LibraryResult } from '../types.ts';
export function canonical(id: string) {
  const url = new URL(id);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('Invalid public URL');
  url.hash = '';
  return url.href;
}
export function rankWeb(query: string, rows: LibraryResult[], load = webCore) {
  const candidates = rows.slice(0, 40).flatMap((r) => {
    try {
      const url = canonical(r.url ?? r.id);
      return [{ ...r, id: url, url, source: 'openweb', hasFullText: true, attribution: r.source }];
    } catch {
      return [];
    }
  });
  const input = candidates.map((c) => [
    c.url,
    c.title.slice(0, 512),
    c.description?.slice(0, 1500) ?? '',
  ]);
  try {
    return load()
      .rank(query, JSON.stringify(input))
      .map((i) => {
        if (!Number.isSafeInteger(i) || i < 0 || i >= candidates.length)
          throw Error('Invalid native rank');
        return candidates.at(i) as (typeof candidates)[number];
      });
  } catch {
    return [...new Map(candidates.map((r) => [r.url, r])).values()];
  }
}
