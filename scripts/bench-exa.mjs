import { readFileSync } from 'node:fs';
import { exaObjective, searchExa, sourceObjective, webRead } from '../src/sources/openweb.ts';
import { rankWeb } from '../src/web/nativeCore.ts';

const targets = JSON.parse(readFileSync('eval/fixtures/web-coverage.json', 'utf8')).rows.filter(
  (r) => r.provider === 'catalog',
);
for (const [index, { query, id, catalog }] of targets.entries()) {
  const book = catalog === 'gutenberg';
  const expected = book ? 'https://www.gutenberg.org/ebooks/' + id : 'https://arxiv.org/abs/' + id;
  const title = (s) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const hits = (u) => {
    const { hostname, pathname } = new URL(u);
    return book
      ? /^(www\.)?gutenberg\.org$/i.test(hostname) &&
          pathname.match(/^\/(?:ebooks|files|cache\/epub)\/(\d+)\b/)?.[1] === id
      : /^(www\.)?arxiv\.org$/i.test(hostname) &&
          pathname
            .replace(/^\/(?:html|pdf|abs)\//, '')
            .replace(/\.pdf$/, '')
            .replace(/v\d+$/, '') === id;
  };
  if (!process.argv.includes('--reads-only'))
    for (const targeted of index % 4 < 2 ? [false, true] : [true, false]) {
      const started = performance.now();
      let row = { id, arm: targeted ? 'catalog' : 'general' };
      try {
        const objective = targeted
          ? exaObjective((book ? 'Project Gutenberg: ' : 'arXiv: ') + query)
          : sourceObjective;
        const { rows, costUsd } = await searchExa(query, 5, objective);
        const ranked = rankWeb(query, rows);
        const rank = ranked.findIndex((r) => hits(r.id)) + 1;
        row = {
          ...row,
          ms: Math.round(performance.now() - started),
          rank,
          raw: rows.length,
          unique: ranked.length,
          costUsd,
        };
      } catch (e) {
        row.error = /429|rate limit/i.test(String(e)) ? 'limited' : 'unavailable';
        if (row.error === 'limited') {
          console.log(JSON.stringify(row));
          process.exit(2);
        }
      }
      console.log(JSON.stringify(row));
    }
  const start = performance.now();
  try {
    const read = await webRead(expected);
    const ms = Math.round(performance.now() - start);
    const again = await webRead(expected);
    console.log(
      JSON.stringify({
        id,
        arm: 'read',
        ms,
        chars: read.text?.length,
        attributed: !!read.externalUrl,
        title: title((read.title ?? '') + ' ' + (read.text ?? '')).includes(title(query)),
        stable: again.text === read.text,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ id, arm: 'read', error: e?.name ?? 'unavailable' }));
  }
}
process.exit(0);
