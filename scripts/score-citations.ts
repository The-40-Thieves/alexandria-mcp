import { readFileSync } from 'node:fs';
import { summary } from './citation-calibration.ts';

const { rows } = JSON.parse(
  readFileSync(process.argv[2] ?? 'eval/fixtures/citation-scores-v1.json', 'utf8'),
);
const report = { version: 2, ...summary(rows) };
console.log(JSON.stringify(report, null, 2));
if (!report.targetMet) {
  console.error(
    'FAIL — citation risk exceeded target, controls were missing or no supported claim passed.',
  );
  process.exitCode = 1;
}
