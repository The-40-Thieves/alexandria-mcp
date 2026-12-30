import { readFileSync } from 'node:fs';
import { summary } from './citation-calibration.ts';

const { rows } = JSON.parse(
  readFileSync(process.argv[2] ?? 'eval/fixtures/citation-scores-v1.json', 'utf8'),
);
const report = summary(rows);
console.log(JSON.stringify(report, null, 2));
if (!report.targetMet) {
  console.error(
    'FAIL — held-out unsupported citation pass rate exceeds target or no test negatives were supplied.',
  );
  process.exitCode = 1;
}
