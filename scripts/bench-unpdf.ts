import { readFileSync, writeFileSync } from 'node:fs';
import { extractPdf } from '../src/web/pdf.ts';

for (const name of ['1706.03762v7', '1810.04805v2']) {
  const buf = readFileSync('data/' + name);
  const t = performance.now(),
    cpu = process.cpuUsage();
  const pages = (await extractPdf(new Uint8Array(buf), name)).pages.map((p) => p.text);
  const used = process.cpuUsage(cpu);
  const metrics = {
    pages: pages.length,
    wall: (performance.now() - t) / 1000,
    cpu: (used.user + used.system) / 1e6,
  };
  console.log(name, metrics);
  writeFileSync('data/' + name + '.unpdf.json', JSON.stringify({ metrics, pages }));
}
