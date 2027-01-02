# Technology stack and compatibility

Development snapshot • 2026-12-30 • standalone 12.0 work on the 11.0.0 codebase

Use [Setup](../README.md#setup) for installation. This page separates what runs in this checkout from the proposed 12.0 integrations. A configured cloud profile is optional.

## What runs today

| Layer | Implementation | Compatibility boundary |
| --- | --- | --- |
| Runtime | Node.js 24+, TypeScript, ESM, npm lockfile | CI runs Node 24 and 26 on Windows and Linux. Keep the [Node support schedule](https://nodejs.org/en/about/previous-releases) and native binary coverage in view. |
| MCP | [Official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/releases), split client and server packages plus Node transport | Test stdio and HTTP separately. A library upgrade alone does not prove support for every protocol revision. |
| Corpus | [Provider selection](../src/pipeline/providers/index.ts) and [local store](../src/pipeline/providers/sqlite.ts) | Unconfigured stdio uses SQLite with [sqlite-vec](https://alexgarcia.xyz/sqlite-vec/features/knn.html) 0.1.9. HTTP does not default to the private local corpus. |
| Inference | [Local provider](../src/pipeline/providers/local.ts), published embedder 2.0.1, Nomic v1.5 q8, 768 dimensions | First use needs model weights. Subsequent embedding works offline. Remote source reads and synthesis have independent requirements. |
| Hosted ingestion | Supabase JS, RPCs and OpenAI-compatible embeddings | Legacy settings retain the hosted pair. The new private PostgreSQL and SQLite providers accept local or hosted embeddings. |
| Source processing | Undici, XML and feed parsers, LinkeDOM, Defuddle, node-html-parser and unpdf | Compare extraction accuracy on fixed inputs before replacing parsers. Separate network cost from CPU work. |
| Quality | Node test runner, TypeScript, Biome, Knip, Vitest benchmarks, [CodSpeed](https://docs.codspeed.io/benchmarks/nodejs) | See [routing](routing-eval.md) and [answer evaluation](answer-eval.md). Performance measurements and citation quality answer different questions. |

## Dependency changes

The table compares direct versions before and after the compatibility pass. The lockfile records transitive resolutions. The embedder and sqlite-vec remain exact pins.

| Package | Before | Tested |
| --- | --- | --- |
| `@biomejs/biome` | 2.6.3 | 2.6.12 |
| `@codspeed/vitest-plugin` | 6.1.0 | 6.1.1 |
| `@modelcontextprotocol/client` | 2.4.0 | 2.6.0 |
| `@modelcontextprotocol/node` | 2.1.2 | 2.1.3 |
| `@modelcontextprotocol/server` | 2.4.0 | 2.6.0 |
| `@supabase/supabase-js` | 2.118.0 | 2.121.0 |
| `@types/node` | 26.6.5 | 26.6.12 |
| `defuddle` | 0.19.6 | 0.19.13 |
| `fast-xml-parser` | 5.11.2 | 5.12.2 |
| `feedsmith` | 3.0.1 | 3.1.0 |
| `knip` | 6.43.0 | 6.59.0 |
| `linkedom` | 0.18.14 | 0.18.15 |
| `node-html-parser` | 9.0.5 | 9.1.0 |
| `openai` | 7.45.0 | 7.82.1 |
| `typescript` | 7.0.2 | 7.1.2 |
| `undici` | 7.30.1 | 7.30.5 |
| `vitest` | 5.0.5 | 5.1.2 |

Two upgrades cross major versions. Revisit [Undici 8](https://github.com/nodejs/undici) with explicit dispatcher tests on Node 24 and 26, including the source fetch path. Revisit [unpdf 3](https://github.com/unjs/unpdf/releases) with worker startup, PDF.js compatibility, page anchors, long files, scans and peak memory measured against 1.9.1. Neither major was installed in this pass.

## Compatibility work still open

**Chat model compatibility.** The [OpenAI schedule](https://developers.openai.com/api/docs/deprecations) lists 14 January 2027 for both `gpt-4o` and `gpt-4o-mini` used in 11.0.0. The development [role defaults](../src/utils/providers.ts) use [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) for chat. Standard short-context [prices](https://developers.openai.com/api/docs/pricing) at review were $0.10 input and $0.50 output per million tokens, compared with $0.15/$0.60 for 4o mini and $2.50/$10 for 4o. Long-context rates differ. Local fixtures test Chat Completions, JSON mode and schema validation. Live model quality and realized spend remain unmeasured.

**Cloud storage.** SQLite remains the local default. [Neon with pgvector](https://neon.com/docs/extensions/pgvector) is the preferred opt-in cloud target for 12.0. [Direct PostgreSQL and independent embedding selection](private-storage.md) are implemented. Cross-library transfers are pending. Compare direct and [pooled](https://neon.com/docs/connect/connection-pooling) behavior, test a transaction on one client, and check [filtered vector recall](https://github.com/pgvector/pgvector) against exact search. A matching dimension alone cannot identify an index. Check model, revision, precision, dimensions and encoding. Require deliberate transfers and verify both directions before switching a library.

**Persistent research.** [Opt-in local snapshots](private-storage.md#research-memory) save questions, claim states and source references. An ingested corpus stores passages. Resumable research also needs a question, claims, evidence anchors, versions, source permissions and correction history. The [July 2026 MCP changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog) make transport state unsuitable for durable research identity. Test restart, explicit authorization, invalidation, forgetting and library isolation independently of any client. Compare [keyword, semantic and passage retrieval](https://arxiv.org/abs/2602.03442) and measure the effect of saved state on supported claims and calls.

**Evaluation.** The [research replay](research-evaluation.md) measures stopping and citation coverage. Compare fixed and live source sets separately. Use [ResearchQA](https://arxiv.org/abs/2509.00496) for scholarly retrieval and [DeepResearch Bench II](https://arxiv.org/abs/2601.08536) for report criteria, after verifying dataset terms and pinning subsets. Hold judges and examples out of tuning. Report citation resolution, claim support, coverage, latency and cost independently. An unresolved passage is a failed citation check even when the answer reads well.

## Local compatibility check, 2 January 2027

The follow-up upgraded OpenAI 7.82.1 to 7.83.0 and unpdf 1.9.1 to 3.1.1. Undici stays at 7.30.5. With 8.14.1 the explicit guarded dispatcher failed on Node 24 on both operating systems. The PDF reader now stops requesting pages at the page or text limit and cleans up page and document resources. See the [local results](runtime-audit.md) for the independent comparisons and limitations.

## Reproduction

Use a fresh Git checkout on Windows or Linux with Node 24 or 26 and npm optional dependencies enabled. Git checks out text with LF even when `core.autocrlf=true`. Run these commands from the repository root in PowerShell or a POSIX shell.

```sh
npm ci
npm run gate
```

The gate includes generated docs, offline routing and answer fixture validation, MCP schema checks and a dry run of the npm package with scripts disabled. The separate optional `node scripts/verify-local.ts` verification downloads embedding model files into a temporary location. It ingests two fixtures and verifies retrieval after restarting with network access disabled for the check. For the test suite alone, run `npm test` after `npm ci`. The test preload selects in-memory state and sets `NODE_ENV=test` on both platforms.

At the dependency-upgrade snapshot before the reader and chat changes, Linux Node 24.24.0 passed 1,512 tests. Windows Node 26.12.1 passed 1,498 with the same 14 reported failures as before the upgrades, including parent failures. Those failures involved oversized HTTP responses, Windows paths in BLS fixtures and Unix permission assertions. The 62 focused provider and retrieval tests and the real local model check passed on Windows. These results do not cover paid providers, hosted deployment or database migration.
