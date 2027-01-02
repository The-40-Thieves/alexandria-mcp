import { writeFileSync } from 'node:fs';
import '../src/sources/all.ts';
import { webCandidates, webRead } from '../src/sources/openweb.ts';
import { getAdapter } from '../src/sources/registry.ts';
import { describe, rankWeb } from '../src/web/nativeCore.ts';

const targets = [
  ['gutenberg', 'Pride and Prejudice', '1342'],
  ['arxiv', 'Attention Is All You Need', '1706.03762'],
  ['gutenberg', 'Frankenstein', '84'],
  ['arxiv', 'Language Models are Few-Shot Learners', '2005.14165'],
  ['gutenberg', 'Moby Dick', '2701'],
  ['arxiv', 'Deep Residual Learning for Image Recognition', '1512.03385'],
  ['gutenberg', 'The Adventures of Sherlock Holmes', '1661'],
  ['arxiv', 'Denoising Diffusion Probabilistic Models', '2006.11239'],
  ['gutenberg', 'The Picture of Dorian Gray', '174'],
  [
    'arxiv',
    'An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale',
    '2010.11929',
  ],
  ['gutenberg', 'A Tale of Two Cities', '98'],
  ['arxiv', 'Generative Adversarial Networks', '1406.2661'],
];
const rows = [];
const blocked = new Set<string>();
for (const [index, [catalog, query, id]] of targets.entries()) {
  const matches = (url: string) => {
    const u = new URL(url);
    if (catalog === 'arxiv')
      return (
        /^(www\.)?arxiv\.org$/i.test(u.hostname) &&
        u.pathname
          .replace(/^\/(?:html|pdf|abs)\//, '')
          .replace(/\.pdf$/, '')
          .replace(/v\d+$/, '') === id
      );
    return (
      /^(www\.)?gutenberg\.org$/i.test(u.hostname) &&
      u.pathname.match(/^\/(?:ebooks|files|cache\/epub)\/(\d+)\b/)?.[1] === id
    );
  };
  for (const provider of ['catalog', ...(index % 2 ? ['exa', 'searxng'] : ['searxng', 'exa'])]) {
    const start = performance.now();
    const record = { catalog, query, id, provider };
    if (blocked.has(provider)) {
      rows.push({ ...record, status: 'rate-limited' });
      continue;
    }
    try {
      if (provider === 'catalog') {
        const direct = await getAdapter(catalog).search(query, 5);
        rows.push({
          ...record,
          status: 'ok',
          ms: Math.round(performance.now() - start),
          rank: direct.findIndex((d) => d.id === id) + 1,
          raw: direct.length,
        });
        continue;
      }
      process.env.ALEXANDRIA_WEB_SEARCH = provider;
      const candidates = (await webCandidates(query, 5)).slice(0, 5);
      const ranked = rankWeb(query, candidates);
      const ms = Math.round(performance.now() - start);
      const rank = ranked.findIndex((r) => matches(r.id)) + 1;
      const summary = {
        ...record,
        status: 'ok',
        ms,
        raw: candidates.length,
        unique: ranked.length,
        rank,
      };
      if (!rank) {
        rows.push(summary);
        continue;
      }
      try {
        const hit = ranked[rank - 1];
        const read = performance.now();
        const result = await webRead(hit.id);
        const latency = Math.round(performance.now() - read);
        const again = await webRead(hit.id);
        rows.push({
          ...summary,
          latency,
          chars: result.text?.length ?? 0,
          attributed:
            hit.attribution === provider && !!result.externalUrl && matches(result.externalUrl),
          stable: result.note === again.note,
          via: result.note?.split(' · ')[1],
        });
      } catch {
        rows.push({ ...summary, readFailed: true });
      }
    } catch (e) {
      if (/429|rate limit/i.test(String(e))) blocked.add(provider);
      rows.push({
        ...record,
        status: blocked.has(provider) ? 'rate-limited' : 'unavailable',
        ms: Math.round(performance.now() - start),
      });
    }
  }
  console.log(index, rows.length);
  writeFileSync(
    'eval/fixtures/web-coverage.json',
    JSON.stringify({ core: describe(), rows }, null, 2) + '\n',
  );
  await new Promise((r) => setTimeout(r, 3100));
}
process.exit(0);
