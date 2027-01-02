# Local Qwen citation verification

30 December 2026 · Windows · feature/local-ingestion · experimental

## Archived experiment

Local model startup and generation are retired. The commands below read the archived decisions without starting a model or changing the fixtures. Timings and model calls in the summaries describe the historical run.

## Original decision rule

The [local verifier follow-up](local-verifier-followup.md) supersedes the screening threshold and prompt below. The original measurements remain here for comparison.

The archived experiment used Qwen3.5 2B for routing and learning extraction, 4B for synthesis and reports, and 9B for citation review after a CPU screen. A low-memory variant used 3B across roles.

Each reference must have a passage. The existing deterministic title veto runs first. Exact bibliographic claims are compared to the title field after that veto. For prose, the CPU reads the title and passage. Long passages are split into overlapping windows to keep the claim intact. The highest entailment probability must exceed 0.5. The GPU then compares the weakest clause with the full evidence and separately judges entailment and preserved qualifications. Only two affirmative booleans pass. Malformed or unavailable reviews do not grant support. A sentence citing multiple works requires each reference to support it, which may reject legitimate multi-source synthesis.

`library_answer` removes unsupported markers and warns. Its remaining prose can include unverified statements. The local `library_research` final check uses current passages matched by source and work. It keeps supported cited sentences, removing headings and uncited prose. It also omits obvious follow-up references when the preceding claim was removed. Saved and budget-limited reports have a separate warning when final review did not run.

## Paired benchmark

The [decision file](../eval/fixtures/local-qwen-research.json) records the generated claims, source IDs, hashes, labels, decisions and counts. The local raw inputs remain in the ignored runtime. Commands use Node 26 from the project root.

```powershell
node scripts/bench-local-qwen.mjs --holdout
node scripts/bench-local-qwen.mjs
```

The replay checks the recorded input digests and recomputes all five policies’ approval counts from the saved rows. No private records or paid model calls entered this evaluation.

The generator ran Alexandria's actual `library_answer` synthesis with local Qwen3.5 4B, one source per query and checking disabled during generation. A local adapter fixed retrieval and routing to the title and abstract in each public snapshot. The questions requested one precise contribution with preserved qualifications. These are newly generated research answers, separate from user history. This experiment measures support given a passage. It does not test live search, full-paper truth or the quality of long reports.

The first four entries of each of six fields supplied 24 development answers. The next four supplied 24 candidate confirmation answers. Before scoring, two were excluded for a repeated paper or title (cond-mat/9402082 and hep-th/9202017). Each original was paired with a different abstract from its field, rotating within each split. Source IDs and titles were distinct across the 46 works. These fields also occur in the existing title fixtures. Support labels come from assistant review before scoring each set, with primary-source checks on the disputed examples. There was no independent human adjudication.

The first binary review passed three of four questionable development answers. The revised review requires a comparison and two structured judgments. The original script's 3B baseline uses Alexandria's existing JSON verification prompt configured locally and requires both support and strength. The Small-only comparison uses the earlier prose threshold of 0.93869111. Values below count approvals, so lower is better for overstatements and swaps.

| Confirmation method | Supported /19 | Overstatements /3 | Wrong works /22 | Median ms |
| --- | ---: | ---: | ---: | ---: |
| Existing JSON prompt with Qwen2.5 3B | 19 | 3 | 2 | 198 |
| DeBERTa Small alone | 12 | 1 | 1 | 96 |
| Small + binary 9B | 18 | 3 | 0 | — |
| Small + structured 3B | 12 | 0 | 0 | 192 |
| Small + structured 9B | 16 | 2 | 0 | 566 |

The structured 9B route scheduled 23 of 44 pairs for GPU review. Timings include the CPU check and mix screened and reviewed examples. Binary review reused CPU scores, so its timing is omitted. No scored runs of the final comparison failed. The two missed qualifications concern the scope of [black-hole silhouettes](https://arxiv.org/abs/astro-ph/0512648) and the interpretation of [ergodic observables](https://arxiv.org/abs/1405.0585v2). The rejected overstatement turned [a study of possible reliability improvements](https://arxiv.org/abs/cs/9907042) into an assertion of success. Three supported answers were lost, concerning spatial interaction, motif clustering and spin relaxation. The combined false acceptance count of 2/25 is dominated by easy swaps. It cannot establish a 10% guarantee for natural prose.

On development, structured 9B kept 16/20 supported answers, accepted 0/4 flagged claims and 0/24 swaps. Structured 3B kept 13/20 with the same rejection counts. The old 3B prompt accepted 20/20, 4/4 and 2/24 respectively. These development results informed the evaluation and should stay separate from confirmation.

## Primary-source review of the four development cases

- [Pestov, section 6](https://arxiv.org/pdf/cs/9901004#page=6) draws a connection under geometric assumptions. The generated answer states the condition but gives the broader interpretation more certainty than the abstract. This is a borderline strength label. Excluding it leaves zero approvals of the other three overstatements for structured 9B.
- [Mutual Search, discussion of open problems](https://arxiv.org/pdf/cs/9902005#page=15) identifies a gap even for two synchronous deterministic agents. The answer incorrectly presents a general exact minimum.
- [Biondi and Righi](https://arxiv.org/pdf/1312.7460#page=1) limit the episodes of exuberance and vagary to some market-confidence conditions. The answer generalizes across conditions.
- [Morrison, verification of predictions](https://arxiv.org/pdf/hep-th/9111025#page=20) distinguishes checked predictions from the remaining ones. The answer omits that distinction.

Keep this profile experimental. Review consequential claims against the source even when both models agree.

## Live integration checks

Both Windows stdio launchers answered MCP initialization as Alexandria 11.0.0 and shut down. The live title check ran the local profile against 96 works in [citation-confirm-v2.json](../eval/fixtures/citation-confirm-v2.json), each with its own title and the first other work from that field. It accepted 96/96 exact titles and 0/96 swaps. This separate title regression does not increase the prose sample size.

Two one-round `library_research` runs replayed actual 4B answers through the answer dependency and used real local planning, extraction, drafting and verification. In 21.7 seconds the scrollbar paper yielded a cited finding about positive reactions, with an objective-coverage warning and no mention of inconclusive objective effectiveness. In 18.6 seconds the electricity paper yielded no verified findings. The CPU screen rejected a valid condition and the remaining sentence depended on that missing context. These runs illustrate loss of coverage even when citation swaps are rejected. They are outside the paired accuracy totals.
