import { readFileSync } from 'node:fs';
import '../src/sources/all.ts';
import { getAdapter } from '../src/sources/registry.ts';

const inputs: string[][] = JSON.parse(
  readFileSync(new URL('../eval/public-reads.json', import.meta.url), 'utf8'),
);
if (process.argv.includes('--catalog'))
  inputs.push(
    ['imf', 'export', 'export'],
    ['oecd', 'education', 'education'],
    ['uspto', 'solar', 'solar'],
    ['epo', 'solar', 'solar'],
    ['openalex', 'Attention Is All You Need', 'attention is all you need'],
  );
for (const [source, query, gold] of inputs) {
  const start = performance.now();
  let outcome = 'unavailable',
    matched = false,
    chars = 0;
  try {
    const adapter = getAdapter(source);
    const row = (await adapter.search(query, 1)).at(0);
    if (row) {
      matched =
        source === 'courtlistener' && query === 'Brown v. Board'
          ? row.reporter === '347 U.S. 483'
          : row.title.toLowerCase().includes(gold);
      const d = await adapter.read(row.id);
      chars = d.text?.length ?? 0;
      outcome = d.metadataOnly ? 'metadata' : chars ? 'text' : 'empty';
    } else outcome = 'empty';
  } catch (e) {
    const message = String(e);
    outcome =
      /requires (?:a |an )?(?:free )?(?:[A-Z_]+_KEY|[A-Z_]+_TOKEN|API key|token)|missing credential/i.test(
        message,
      ) && !/HTTP \d+/.test(message)
        ? 'credentials'
        : /aborted|timeout/i.test(message)
          ? 'timeout'
          : (message.match(/HTTP \d+/)?.[0] ?? 'unavailable');
  }
  console.log(
    JSON.stringify({ source, outcome, matched, chars, ms: Math.round(performance.now() - start) }),
  );
}
