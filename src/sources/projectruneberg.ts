import { parse } from 'node-html-parser';
import type { LibraryResult } from '../types.ts';
import { fetchText } from '../utils/http.ts';
import { normaliseWhitespace, stripHtml } from '../utils/text-clean.ts';
import { register, truncateText } from './registry.ts';

const BASE = 'https://runeberg.org/peergynt/';
const AUTHORS = ['Henrik Ibsen'];
// The old English TOCs no longer resolve. The Norwegian edition is published
// as individual HTML scenes. Keep each read within one source request.
const scenes = [3, 8, 4, 13, 10].flatMap((count, index) =>
  Array.from({ length: count }, (_, j) => {
    const act = index + 1;
    const scene = j + 1;
    const page = `${act}${String.fromCharCode(97 + j)}`;
    return {
      act,
      scene,
      id: `ibsen-peer-gynt:${page}`,
      url: `${BASE}${page}.html`,
      title: `Peer Gynt — Act ${act}, Scene ${scene}`,
    };
  }),
);

export function runbergSearch(query: string, limit: number): LibraryResult[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const subjects = ['Norwegian drama', 'Folklore', 'Scandinavian literature'];
  return scenes
    .filter(({ title }) => {
      const hay = [title, ...AUTHORS, ...subjects].join(' ').toLowerCase();
      return terms.every((term) => hay.includes(term));
    })
    .slice(0, limit)
    .map(({ id, title, url }) => ({
      id,
      title,
      source: 'projectruneberg',
      authors: AUTHORS,
      year: 1867,
      language: 'no',
      subjects,
      hasFullText: true,
      previewUrl: url,
    }));
}

export async function runbergRead(id: string) {
  const entry = scenes.find((s) => s.id === id);
  if (!entry)
    throw new Error(
      `Unknown Project Runeberg scene "${id}". Search for Peer Gynt to select a scene.`,
    );
  const html = await fetchText(entry.url);
  const title = parse(html).querySelector('title')?.text;
  const scene = html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)<hr\b/i);
  const heading = scene && stripHtml(scene[1]).replace(/\s+/g, ' ').trim();
  const text =
    scene && normaliseWhitespace(stripHtml(scene[2].replace(/<(?:dt|dd|br|p)\b[^>]*>/gi, '\n')));
  if (
    !title?.includes('Peer Gynt') ||
    heading !== `Akt ${entry.act} Scene ${entry.scene}` ||
    !text ||
    text.length < 100
  ) {
    throw new Error(`Project Runeberg returned no matching scene for "${id}".`);
  }
  return { text, title: entry.title, authors: AUTHORS, externalUrl: entry.url };
}

register('projectruneberg', {
  description: 'Project Runeberg — Henrik Ibsen’s Peer Gynt in Norwegian, by act and scene.',
  supportsIngest: true,
  kind: 'scrape',
  cluster: 'literature',
  freshness: 'static',
  homepage: 'https://runeberg.org',
  verifiedAt: '2026-12-30',
  search: (q, l) => Promise.resolve(runbergSearch(q, l)),
  async read(id) {
    const raw = await runbergRead(id);
    return { ...raw, ...truncateText(raw.text) };
  },
});
