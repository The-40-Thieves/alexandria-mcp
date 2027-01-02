# Alexandria 12.0 candidate review

30 December 2026 · local feature/local-ingestion · Windows Node 26.12.1

**Hold publication.** The package still identifies as 11.0.0. The candidate is the uncommitted working tree on f1b4e19e594176e5875a13d75809870428b2d195. Lockfile SHA-256 is 9abe849358d0020d113dfeb4a77a68bc72b7b4587a403e04ea5a7a0a96044c27. An immutable release commit, clean platform rerun and owner sign-off are outstanding.

## Follow one disputed claim

Ask “What did Quartz record?” using the [six held-out synthetic tasks](../eval/research-v1.json). The survey and replication support 12 units. In the 11.0.0 replay, stopping there missed the objection. In the candidate, open all three records and preserve the disagreement. Slate shows the same improvement. All four uncontested tasks retain full coverage. A retrieved objection is evidence to inspect, not a verdict on truth.

| Six tasks, one run | 11.0.0 | Candidate |
| --- | ---: | ---: |
| Required sources found | 12/14 | 14/14 |
| Retrieval calls | 20 | 18 |
| Scripted chat calls | 66 | 62 |
| Estimated tokens | 17,749 | 17,373 |
| Summed elapsed ms | 176 | 283 |

[Raw rows](../eval/fixtures/release-replay.json) come from the same bench-research.ts script and eval/research-v1.json in both arms. Export src and package.json from 8433a7008f9be67f2d95c5a4d5841d631d4fc3b8 to a clean temporary directory, provide the same installed dependencies, place the current script in its scripts directory and run both scripts from the candidate root. The loopback model is deterministic. It measures retrieval behavior. It cannot establish answer faithfulness, production latency or historical dependency performance.

## Reproduce the local experience

1. From the checkout run `node scripts/verify-local.ts` with the real q8 model. The first run may fetch weights. The second process forbids network traffic. A duplicate retry is ignored and both search modes recover the exact attributed passage. No external library account is required.
2. Run `node scripts/bench-passages.ts`. Baseline, keyword and semantic retrieval each found 14/14 targets. Keyword and semantic reads resolved 47 passages in total. Follow the [worked MCP example](../skills/alexandria/SKILL.md) to inspect and forget a private snapshot.
3. Run `node scripts/bench-resume.ts` and `node scripts/verify-research-history.ts`. Birch used 14 calls fresh, 9 resumed, 0 on complete reuse and 13 after refresh. A one-call cap yielded a partial result. The history replay retained seven citations. Correction and withdrawal reopened the measurement while keeping the control confirmed and location disputed.
4. Run `node scripts/bench-recommend.ts`. Across six categories of arXiv abstracts, category matches in 60 returned slots were 10 without ranking, 22 with one TF-IDF seed, 41 with six TF-IDF seeds and 40 with six linear seeds. This proxy does not measure reader preference. Try library_recommend with mode tag and a private tag, then mode seed and a returned source:id.
5. Follow the [versioned reading example](research-trials.md#reading-and-recommendations) with tex:1706.03762v7. Inspect the architecture and attention sections using the returned section IDs. Cite the exact version, section and passage. As a project note, compare how the proposed retriever ranks conflicting passages. Keep that hypothesis distinct from claims made by the paper.

## Local verification and release disposition

The owner kept Alexandria and put publication on hold. This working tree is a rehearsal. See the [distribution record](distribution-review.md) for the offline package check and [hosted rehearsal](hosted-rehearsal.md) for the isolated client check.

| Workstream | Local evidence and limits |
| --- | --- |
| Baseline and research memory | [Six fixed questions](../eval/fixtures/release-replay.json) and [memory evaluation](research-evaluation.md#memory-gate) cover THE-1164, THE-2259 and THE-2264. This rerun resolved 18 citations with none unreachable, using 18 retrieval calls, 62 scripted chat calls and 17,373 estimated tokens. No generated-answer quality claim follows from that replay. |
| Ingestion, cloud choice and budget | THE-1158 and THE-1163 cover [real local ingestion](private-storage.md) and [budget controls](research-costs.md). The prior [Neon checks](private-storage.md#conformance) and [migration record](research-controls.md#moving-a-library) cover THE-2265 and THE-2266. Legacy Supabase verification used a replica. |
| Anchors and recommendations | THE-2261 resolved 20 keyword and 27 semantic passages. All three modes matched 14/14 required works. Seed recommendations recovered 8/8 targets. See [reading and recommendations](research-trials.md#reading-and-recommendations) for THE-1060 and THE-1061. |
| Trust, recall, claims and stance | THE-1159, THE-1160, THE-1161, THE-1162 and THE-2080 share the [controlled evidence study](evidence-trial.md). Graph retrieval gained 25 percentage points on repeated synthetic templates. Automatic stance hints lost 33.04 points of grounded success. Keep graph expansion opt-in and stance for inspection. The [v2 title verifier](research-evaluation.md#citation-verifier-v2) reduced accepted swaps from 3/12 to 0/12 and retained the one supported original. A separate 96-work confirmation accepted all exact titles and no swaps. These checks do not establish general claim accuracy. |
| Sources, citations and extraction | [Export validation](https://linear.app/the-13th-letter/issue/THE-2078) covered 20 Zotero round trips. See [coverage](local-benchmarks.md) for THE-1165, [route comparisons](official-source-comparison.md) for THE-2079 and [rights checks](research-trials.md#hathitrust-volume-controls) for THE-2081. HathiTrust reader links remain metadata-only. See [extraction](extraction-trial.md) and [provider compatibility](research-controls.md#optional-workers-ai) for THE-1231 and THE-1280. |
| External gates | THE-961 has no new submissions. THE-2075 has local evidence only. The published score, README and official connector checks await release authorization. THE-2077 remains parked. THE-2269 remains a separate testnet experiment. |

## Remaining checks

The full Windows gate passed directly in the working tree after normalizing 322 files to LF. Biome checked 484 files with no errors. Typecheck, build, Knip, generated docs and a 904-file offline package dry run passed. Windows Node 26.12.1 and WSL Ubuntu Node 24.21.0 each passed 1,601 tests and the v2 citation diagnostic. Verify the final tree on each supported platform. Review [quality evidence](research-evaluation.md), [cost controls](research-costs.md), [local and optional hosted storage](private-storage.md) and [migration controls](research-controls.md). Retain SQLite as the default. Prior disposable Neon evidence and the local Supabase replica do not establish live legacy portability.

Keep the measured REST routes and resolve the remaining authorized HathiTrust text check before claiming coverage. Use the [approved name and scoped identity](alexandria-naming.md) (THE-2074). Review commercial name overlap and confirm the owner release decision, final migration guide, hosted endpoint and connector (THE-2075), published README, quality score and distribution checks (THE-961). No publication, private service retirement or production billing is part of this review.
