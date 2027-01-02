# Research and runtime checks

2 January 2027 · THE-2280 and THE-2281 · local development only

## Research restart and retry

Run `node --import ./scripts/eval-env.ts scripts/bench-resume.ts`. The Birch fixture starts fresh Node processes against a temporary research library and a loopback chat server. The host ledger prices are synthetic. No money changed hands.

| Path | Calls | Tokens | Simulated USD |
| --- | ---: | ---: | ---: |
| Fresh | 14 | 3,385 | 0.011 |
| Resume after the checkpoint | 9 | 2,250 | 0.007 |
| Duplicate saved request | 0 | 0 | 0 |
| Reuse | 0 | 0 | 0 |
| Refresh | 13 | 3,236 | 0.010 |
| Budget stop | 1 | 234 | 0.001 |

The interrupted prefix had already used five calls. Resuming avoided repeating those calls. The two findings and four evidence anchors matched the fresh run. A duplicate returns its saved receipt. Inspect or resume a partial checkpoint with a new run ID. Changing the payload while reusing an ID fails before provider work.

Reservations expire one minute after the requested budget, capped at 31 minutes. A charged failure without a checkpoint reserves the ID for 24 hours because the outcome is uncertain. Admission removes expired reservations and limits the library to 256 active or uncertain entries. A stale worker cannot finalize a newer reservation. Forgetting a run revokes associated reservations. Private database snapshots use version checks at reservation, checkpoint and release. This run covered local persistence and in-memory projection tests. No remote database was contacted.

Subscribe to the Node diagnostics channel `alexandria.research.metrics` to observe outcome, elapsed milliseconds, calls, tokens, cache hits and estimated USD. The event excludes request text, evidence, identifiers and credentials. No exporter runs by default.

`npm run check:offline` validates 96 routing fixtures, 20 answer fixtures and the input/output schema hashes of 11 MCP tools. It exercises source listing over in-memory MCP. For the optional sibling site comparison run `node --import ./scripts/eval-env.ts scripts/verify-research-contract.ts <site-checkout>`. Four UTC rollover cases and the two browser-only tools on the playground matched the local site code.

## Runtime comparisons

Each dependency changed alone against the same baseline on Windows and Linux, Node 24.24.0 and 26.12.1. The 109 focused tests per cell covered dispatcher isolation, provider calls, caching, cancellation, retries, PDF extraction and research budgets. A separate loopback TLS server verified HTTP/1.1, HTTP/2 and abort behavior in all 16 cells.

| Configuration | Node 24 on both systems | Node 26 on both systems |
| --- | --- | --- |
| OpenAI 7.82.1, unpdf 1.9.1, Undici 7.30.5 | Pass | Pass |
| OpenAI 7.83.0 | Pass | Pass |
| unpdf 3.1.1 | Pass | Pass |
| Undici 8.14.1 | Explicit dispatcher failed | Pass |

The combined installation uses OpenAI 7.83.0, unpdf 3.1.1 and Undici 7.30.5. With Undici 8 the built-in Node 24 fetch rejected the explicit dispatcher with `invalid onRequestStart method`. Preserve the guarded fetch path. To repeat the protocol probe, provide a disposable test key and a certificate with the 127.0.0.1 IP SAN to `node scripts/verify-http2.ts <key.pem> <cert.pem>`. The test trusts that certificate only on its own agents.

## PDF and text coordinates

The worker requests pages sequentially, stops at 500 pages or 200,000 UTF-16 code units, preserves blank pages and reports clipping. Separators contribute to the limit. PDF.js may still allocate the content of one large page before clipping. The existing network cap and worker timeout remain important.

Two public papers were already cached locally. Values below are single Windows elapsed times in milliseconds. OpenDataLoader includes JVM startup. Xberg used no OCR or cache. Startup, load and page layout vary, so these observations do not establish throughput or accuracy rankings.

| Input | Pages | Bounded unpdf 1.9.1 | Bounded unpdf 3.1.1 | Xberg 1.5.5 | OpenDataLoader 2.7.0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Attention v7](https://arxiv.org/abs/1706.03762v7) | 15 | 490 | 399 | 173 | 2,352 |
| [BERT v2](https://arxiv.org/abs/1810.04805v2) | 16 | 195 | 156 | 153 | 2,157 |

Both unpdf builds reproduced all 31 stored page texts. All readers preserved order, the two score pairs on pages 8 and 6 respectively (28.4 and 41.8, 86.7/85.9 and 72.1), and the Cho and Akbik reference anchors on pages 11 and 10. Xberg detected 4 and 6 tables but separated some values from row labels in page text. OpenDataLoader retained 599 and 609 boxes and marked 2 and 0 tables. Neither alternative became a runtime dependency. This small comparison leaves scans, OCR quality and peak memory unmeasured.

With local Rust and WASM artifacts present, `node scripts/compare-extraction.ts` matched text and five UTF-16 spans on both Windows runtimes, including accented, CJK and supplementary characters. These are HTML reader offsets. The PDF comparison uses page text and page positions.

## Offline verification

Run `npm run gate` after installing the locked dependencies. The distribution check uses offline dry-run packing with lifecycle scripts disabled. The registry, plugin, desktop and npm identities remain at 11.0.0 with 159 documented sources.

Historical verifier checks read stored JSON only. `npm run bench:qwen` and its `-- --holdout` variant checked 48 and 44 decisions. `npm run bench:qwen:expanded` checked 238 pairs and 96 scope cases. `python scripts/score-ablation.py` and its `--probe` variant checked 240 answers each. These are replays of archived results. No model was started.
