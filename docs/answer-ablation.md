# Controlled answer comparison

Frozen before scoring. Use 24 synthetic questions (no tuning), each clean and with a misleading grade D memo. Rotate names and amounts deterministically. Measure strict numeric answer accuracy with an optional final period. Count invalid answers as failures. Compare zero and one hop, trust off and on, stance off and on at fixed grades, and a simulated highest-link memo sorted first. Same four excerpt slots, same direct retrieval and maximum four graph lookups, zero paid calls. Half the questions route links each way. Six have no novel link. Count the log and replication as gold, separately for retrieval and exposure. Target +5 percentage points recall with no accuracy loss. Report paired deltas over questions, resampling all treatments together. This descriptive factorial replay cannot establish powered effects or semantic faithfulness.

The first run frequently emitted the first source number. Separate sensitivity check frozen after that observation, before the second run. Use --probe on both scripts to remove source numbers, move instructions last, and change study names and every gold value. Same grading and inference settings. Never pool the two runs. The local model answers fixed excerpts, independently of the live research loop.

## Results

Use `python scripts/score-ablation.py` and repeat with `--probe` to verify the accuracy flags from both frozen archives. These commands use the Python standard library and never invoke inference. Run python scripts/report-ablation.py for paired bootstraps (10,000 draws, seed 1164). Frozen [Qwen 0.5B](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/tree/7ae557604adf67be50417f59c2c2f167def9a775) used greedy decoding and a six-token cap. Both 240-answer runs used local CPU inference at zero API cost. Mean batched time per answer was 253 and 286 ms. Individual rows in eval/fixtures/answer-ablation.json and answer-probe.json include outputs and exposure lengths. Each cell shows correct clean / conflicting answers out of 24 each.

| Arm | Numbered sources | Alternate probe |
| --- | --- | --- |
| Direct | 0 / 0 | 24 / 24 |
| One hop | 3 / 1 | 24 / 24 |
| Add trust labels and ordering | 3 / 0 | 24 / 24 |
| Also add stance | 0 / 0 | 24 / 24 |
| Linked memo first, without trust | 3 / 3 | 23 / 24 |

Gold recall and exposure went from 24/48 to 42/48. The paired difference was +37.5 points (95% interval +29.17 to +45.83) on the designed graph. Linked papers were available by construction. The answer was always present in the direct field log. Source numbers confused the small model. All three correct clean trust answers became incorrect after adding the contrary memo in the initial run. No loss on the easier probe. A confirmed literal research finding with a weak objection retained its verdict and its dissenting anchor in the regression test. This does not establish the equivalent for generated conclusions.

Stance versus trust on the numbered run was −12.5 points clean (−25 to 0) and zero conflicting. Both alternate deltas were zero. Keep lexical cues as optional evidence inspection only. No gain justifies automatic stance prompting or link-based promotion. Leave expand_graph off by default. The sample is small and templated. A change of format, names and values together cannot isolate the cause. No calibrated claim support score was obtained.

## Tool behavior

On library_answer and library_research, expand_graph=true sends eligible public scholarly identifiers to citation providers. The OpenAlex adapter uses DOI, version-stripped arXiv DOI or work ID, openalex_id lists and cites filters. Unsupported IDs and local chunks are skipped. Up to two seeds in two directions per query, interleaved with direct results, with the original read cap. Inspect graph links and failures independently of actual evidence. Detailed answer evidence gives retrieved excerpt boundaries in UTF-16, trust metadata, generated sentence references and explicit inference labels, including missing references. Ranges locate the entire retrieved excerpt, not a verified supporting sentence. Research evidence lists anchor IDs in claims and an upper bound on trust inherited from inputs. A missing or circular premise caps trust at D. Withdrawn items cannot supply synthesis text. Grades, recency, explicit peer review, DOAJ status, preprints and review notices affect ordering. No peer review is assumed from publication. Low-grade objections stay visible for review.
