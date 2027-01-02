import '../src/sources/all.ts';
import { getAdapter } from '../src/sources/registry.ts';
import { pool } from '../src/utils/mcpClientPool.ts';
import { rankWeb } from '../src/web/nativeCore.ts';

const exa = { name: 'exa-public', url: 'https://mcp.exa.ai/mcp', timeoutMs: 15000 };
for (const [query, match] of [
  [
    'Pride and Prejudice Jane Austen Project Gutenberg 1342',
    /gutenberg\.org\/(?:ebooks|files|cache\/epub)\/1342\b/i,
  ],
  [
    'Alice in Wonderland Lewis Carroll Project Gutenberg 11',
    /gutenberg\.org\/(?:ebooks|files|cache\/epub)\/11\b/i,
  ],
  [
    'Frankenstein Mary Shelley Project Gutenberg 84',
    /gutenberg\.org\/(?:ebooks|files|cache\/epub)\/84\b/i,
  ],
] as const) {
  for (const source of ['gutenberg', 'searxng', 'exa'] as const) {
    const start = performance.now();
    try {
      const rows =
        source === 'exa'
          ? [
              ...(await pool.call(exa, 'web_search_exa', { query, numResults: 5 })).text.matchAll(
                /^URL:\s*(https?:\/\/\S+)/gm,
              ),
            ].map((m) => ({
              id: m[1],
              source,
              title: m[1],
              hasFullText: false,
              authors: [],
              url: m[1],
            }))
          : await getAdapter(source).search(
              source === 'gutenberg' ? query.split(/ Jane| Lewis| Mary/)[0] : query,
              5,
            );
      const ms = Math.round(performance.now() - start);
      const ranked = source === 'gutenberg' ? rows : rankWeb(query, rows);
      const hit = ranked.find((r) =>
        match.test(source === 'gutenberg' ? 'gutenberg.org/ebooks/' + r.id : r.id),
      );
      const stat = { query, source, ms, raw: rows.length, unique: ranked.length, hit: !!hit };
      if (!hit || source === 'gutenberg') {
        console.log(JSON.stringify(stat));
        continue;
      }
      try {
        const t = performance.now();
        const page = await getAdapter('openweb').read(hit.id);
        const readMs = Math.round(performance.now() - t);
        const second = performance.now();
        const cached = await getAdapter('openweb').read(hit.id);
        console.log(
          JSON.stringify({
            ...stat,
            readMs,
            cacheMs: Math.round(performance.now() - second),
            attributed: !!page.externalUrl,
            chars: page.text?.length,
            stable: cached.note === page.note,
            note: page.note,
          }),
        );
      } catch {
        console.log(JSON.stringify({ ...stat, read: false }));
      }
    } catch (e) {
      console.log(
        JSON.stringify({
          query,
          source,
          ms: Math.round(performance.now() - start),
          failure: String(e).slice(0, 100),
        }),
      );
    }
  }
}
process.exit(0);
