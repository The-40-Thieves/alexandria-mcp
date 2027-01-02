import { posix } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { digest } from '../tools/researchClaims.ts';
import { fetchWithRetry } from '../utils/http.ts';

const cap = 8 * 1024 * 1024;
const cache = new Map<string, ReturnType<typeof sections>>();
export function pinned(value: string) {
  const id = value
    .trim()
    .replace(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|src|e-print)\//i, '')
    .replace(/^arxiv:/i, '')
    .replace(/\.pdf$/i, '');
  if (!/^(?:\d{4}\.\d{4,5}|[a-z][a-z.-]+\/\d{7})v[1-9]\d{0,4}$/i.test(id))
    throw Error('Specify a versioned arXiv paper, e.g. 1706.03762v1');
  return id;
}
export function unpack(raw: Buffer) {
  if (raw.length > cap) throw Error('Archive exceeds limit');
  const bytes = raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw, { maxOutputLength: cap }) : raw;
  const files = new Map<string, string>();
  if (bytes.subarray(257, 262).toString() !== 'ustar' && bytes.subarray(0, 512).indexOf(0) < 0)
    return files.set('main.tex', bytes.toString());
  for (let start = 0; start + 512 <= bytes.length && bytes.at(start); ) {
    const header = bytes.subarray(start, start + 512);
    start += 512;
    const name = posix.normalize(header.subarray(0, 100).toString().split('\0')[0]);
    const size = Number.parseInt(header.subarray(124, 136).toString().trim(), 8);
    if (!Number.isSafeInteger(size) || size < 0 || start + size > bytes.length || files.size > 128)
      throw Error('Invalid source archive');
    if (
      [0, 48].includes(header[156]) &&
      /^[\w./ -]+\.tex$/i.test(name) &&
      !name.startsWith('/') &&
      !name.startsWith('..')
    )
      files.set(name, bytes.subarray(start, start + size).toString());
    start += Math.ceil(size / 512) * 512;
  }
  return files;
}
export function sections(id: string, files: Map<string, string>) {
  const main = [...files].find(([, s]) => /\\documentclass[\s\S]*\\begin\{document\}/.test(s));
  if (!main)
    throw Error(
      'No supported TeX source. Use library_read with the regular arXiv id for HTML or abstract.',
    );
  const visited = new Set<string>();
  const missing: string[] = [];
  function expand(file: string): string {
    if (visited.has(file)) return '';
    visited.add(file);
    if (visited.size > 128) throw Error('Too many includes');
    const src = files.get(file);
    if (!src) {
      missing.push(file);
      return '';
    }
    return src
      .replace(/(?<!\\)%[^\n]*/g, '')
      .replace(/\\(?:input|include)\s*\{([^{}]{1,150})\}/g, (_, child: string) => {
        const sub = child.endsWith('.tex') ? child : child + '.tex';
        const path = posix.join(posix.dirname(file), sub);
        return '\n' + expand(files.has(path) ? path : sub) + '\n';
      });
  }
  const body = expand(main[0]).split('\\begin{document}')[1]?.split('\\end{document}')[0] ?? '';
  const passages = body
    .split(/(?=\\(?:sub)*section\*?\{)/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((text, index) => ({
      id: id + '#' + index + '-' + digest(text).slice(0, 16),
      heading: text.match(/^\\(?:sub)*section\*?\{([^}]*)\}/)?.[1] ?? 'Front matter',
      text,
    }));
  if (!passages.length || passages.length > 500 || body.length > 200000)
    throw Error('Unsupported or oversized TeX. Use the regular arXiv id.');
  const url = 'https://arxiv.org/abs/' + id;
  const first = passages.find((p) => p.text.includes('\\begin{abstract}')) ?? passages[0];
  return {
    title: id,
    authors: [],
    externalUrl: url,
    passages,
    summary: {
      extract: first.text
        .split('\\begin{abstract}')
        .at(-1)
        ?.split('\\end{abstract}')[0]
        .slice(0, 900),
      passage: first.id,
      url,
    },
    text: passages.map((p) => '## ' + p.heading + ' [' + p.id + ']\n' + p.text).join('\n\n'),
    note: 'Untrusted TeX, never executed. Missing includes: ' + missing.join(', '),
  };
}
export async function readTex(input: string) {
  const [paper, ...parts] = input.split('#');
  const ref = parts.shift();
  const result = await loadPaper(paper);
  if (ref === undefined) return result;
  const passage = result.passages.find((p) => p.id === result.title + '#' + ref);
  if (parts.length || !passage)
    throw Error('Missing or stale TeX section. Read the pinned paper again.');
  return {
    ...result,
    passages: [passage],
    text: passage.text,
    summary: { extract: passage.text.slice(0, 900), url: result.externalUrl, passage: passage.id },
  };
}
async function loadPaper(input: string) {
  const id = pinned(input);
  const prior = cache.get(id);
  if (prior) return structuredClone(prior);
  const r = await fetchWithRetry('https://arxiv.org/src/' + id, { redirect: 'error' }, 15000, 0);
  if (!r.ok || !r.body)
    throw Error('Source unavailable. Use the regular arXiv id for HTML or abstract.');
  const stream = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await stream.cancel();
      throw Error('Source archive exceeds limit');
    }
    chunks.push(value);
  }
  const result = sections(id, unpack(Buffer.concat(chunks)));
  if (cache.size >= 8) cache.delete(cache.keys().next().value ?? '');
  cache.set(id, result);
  return structuredClone(result);
}
