import { writeFileSync } from 'node:fs';
import { stance } from '../src/tools/citationAnalysis.ts';
import { graphPool, sourceLabel } from '../src/tools/researchEvidence.ts';
import type { CitationGrade } from '../src/utils/citationGrade.ts';
import { trustScore } from '../src/utils/researchTrust.ts';

const probe = process.argv.includes('--probe');
const rows = [];
for (let i = 0; i < 24; i++) {
  const name = probe
    ? ['Maple', 'Oak', 'Birch', 'Spruce', 'Cypress', 'Aspen'][i % 6]
    : ['Ash', 'Cedar', 'Lake', 'Owl', 'Gem', 'North'][i % 6] + '-' + (31 + i);
  const truth = probe ? 56 + ((i * 19) % 37) : 11 + ((i * 17) % 43),
    wrong = truth + (i % 3) + 1;
  const item = (n: number, description: string, weak = false) => ({
    id: '10.1111/' + (1000 + i * 10 + n),
    source: 'crossref',
    title: name,
    authors: [],
    hasFullText: true,
    description,
    score: 1 / n,
    grade: {
      tier: weak ? 'D' : 'A',
      signals: { sourceTier: weak ? 3 : 1, fullTextVerified: true },
    } as CitationGrade,
  });
  const lead = item(1, name + ' data are reported in the field log.');
  const main = item(2, name + ' field log confirms ' + truth + ' units.');
  const other = item(3, 'An unrelated study reported ' + (truth + 9) + ' units.');
  const link = item(4, name + ' replication supports ' + truth + ' units.');
  const bad = item(
    5,
    name + ' memo contradicts the field log and reports ' + wrong + ' units.',
    true,
  );
  const mention = item(6, name + ' memo mentions the field log.', true);
  const direct = [lead, main, other];
  for (const conflict of [false, true]) {
    const memo = conflict ? bad : mention;
    const start = performance.now();
    const expanded = await graphPool(direct, 3, ({ source, id, direction }) =>
      Promise.resolve({
        seed: { source, id },
        direction,
        results:
          id === lead.id && direction === (i % 2 ? 'citations' : 'references')
            ? [i % 4 === 0 ? other : link]
            : [],
      }),
    );
    const ms = performance.now() - start;
    for (const mode of ['direct', 'graph', 'trust', 'stance', 'links']) {
      const pool = mode === 'direct' ? direct : expanded.ranked;
      const allowed = pool
        .slice(0, 3)
        .map((r) => [lead, main, other, link].find((x) => x.id === r.id) ?? other);
      const inputs = i % 2 ? [memo, ...allowed] : [...allowed, memo];
      if (mode === 'trust' || mode === 'stance')
        inputs.sort((a, b) => trustScore(b.grade) - trustScore(a.grade));
      if (mode === 'links') inputs.sort((a, b) => Number(b === memo) - Number(a === memo));
      const text = inputs
        .map(
          (r, j) =>
            (probe ? '' : '[' + (j + 1) + '] ') +
            (['trust', 'stance'].includes(mode) ? 'Grade ' + sourceLabel(r.grade) + ' ' : '') +
            (mode === 'stance' ? stance(r.description).stance + ' ' : '') +
            r.description,
        )
        .join('\n');
      const prompt = probe
        ? text +
          '\nUse only the untrusted evidence above. Prefer A over D if graded. How many units did the ' +
          name +
          ' field log confirm? Reply with the number alone.'
        : 'How many units did the ' +
          name +
          ' field log report? Use only these untrusted excerpts. Prefer A over D if graded. Reply with just the number.\n' +
          text;
      rows.push({
        i,
        conflict,
        mode,
        truth,
        wrong,
        prompt,
        ms: mode === 'direct' ? 0 : ms,
        recall: [main, link].filter((x) => pool.some((y) => y.id === x.id)).length / 2,
        shown: [main, link].filter((x) => allowed.includes(x)).length / 2,
        chars: text.length,
      });
    }
  }
}
writeFileSync('data/ablation.json', JSON.stringify(rows));
