# Extraction experiment

Before running the comparison, require at least 95% vocabulary recall, 95% precision and no drop versus Defuddle in either metric on each readable page. Require correct reading order, no empty-page promotion, equivalent native and WASM output in Node and Bun, bounded failure handling, and a twofold median speedup on a representative corpus. Until these checks pass the server retains Defuddle and unpdf. Synthetic checks only qualify the harness.

## Results

Run scripts/compare-extraction.ts with Node or Bun after building both targets as described in [Research tools](research-trials.md). Each median covers five in-process runs on an Intel Core i9-10900K. Values are milliseconds. CPU totals include initialization and have coarse resolution.

| Runtime | Readability | Defuddle | Native | WASM |
| --- | --- | --- | --- | --- |
| Node 26.12 | 1.40 | 4.79 | 0.109 | 0.244 |
| Bun 1.4.4 | 2.54 | 9.40 | 0.064 | 0.711 |

All four recovered every expected vocabulary term without additional terms on the synthetic article. Empty HTML yielded zero characters. The native output matched WASM on both runtimes. Native CPU totals rounded down to zero on this short sample. The i9 measurement does not establish production throughput.

The two-page sample PDF preserved page order with unpdf. Total CPU time was 141 ms in Node and 172 ms in Bun. This sample does not establish accuracy on scientific tables, references or formulas. No Python PDF dependency was added.

## Scientific PDFs

On Windows x64, i9-10900K, Python 3.12.13, Docling 2.159.2 CPU with table structure enabled and OCR off, run node scripts/bench-unpdf.ts then python scripts/bench-docling.py after saving [Attention v7](https://arxiv.org/pdf/1706.03762v7) and [BERT v2](https://arxiv.org/pdf/1810.04805v2) in data/ under their exact versioned IDs without extensions. Set OMP_NUM_THREADS=4 and use a CPU torch build. Sequential single runs, cached weights, including first conversion startup, excluding downloads.

Wall / CPU seconds for Attention and BERT respectively were 0.408 / 0.593 and 0.163 / 0.266 with unpdf, 27.589 / 129.891 and 23.375 / 132.266 with Docling. Both produced 15 + 16 pages and kept both spot-checked rows (big 28.4, 41.8 on p8 and LARGE 86.7/85.9, 72.1 on p6), both reference names (Cho p11 and Akbik p10), both reading-order checks (introduction before background on p2 and abstract before introduction on p1), and the BERT no-answer expression on p7. Docling preserved table delimiters where unpdf flattened cells. Attention p4 lost exponent layout with unpdf and became an undecoded formula marker in Docling. Page checks cover these anchors only. Retain unpdf. A separate service is unjustified on these two papers. No PyMuPDF4LLM or runtime Python dependency.
