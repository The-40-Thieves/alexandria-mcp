# Research evaluation v1

See the [local evidence trial](evidence-trial.md) for the subsequent controlled graph, conflict and stance comparison. Its calibrated numeric scorer uses a fixed evidence ledger. It cannot judge unrestricted prose.

Run `node scripts/bench-research.ts` from a clean install. The v1 baseline uses the 11.0.0 research loop (8433a7008f9be67f2d95c5a4d5841d631d4fc3b8). To reproduce the old control after upgrading, run the same script and fixtures in a checkout of that revision with its dependencies. Capture stdout as JSON. No paid credentials required.

## Fixed replay

The original synthetic questions, documents and expected evidence IDs live in eval/research-v1.json. The first two are development only. Hold the remaining six fixed. The loop uses depth three, breadth two, and a one-minute cap. The local scripted chat responder returns fixed answers, not model judgments. It simulates an optimistic coverage response on conflicting records and a conservative one on clean records. No stochastic sampling or external traffic. This deliberately exercises stop conditions. It cannot estimate live model accuracy or generalization.

Check each citation by work ID and exact passage offsets. Fabricated IDs and wrong spans fail. Unreachable sources are reported separately. Section coverage is the share of required evidence items retrieved. Evaluate clean and conflicting cases separately. Report queries, chat requests, estimated tokens (UTF-16 characters divided by four rounded up per exchange), wall time and USD per task. Report faithfulness and cost per supported claim only with THE-1160's held-out calibrated verifier. Do not infer support from resolution. Use the same cases and budgets for retraction, citation-hop, stopping and stance ablations. Report paired mean deltas and a 95% paired bootstrap interval over questions with fixed seed 1164. Target detectable change 5 percentage points at two-sided 5% significance and 80% power. Re-estimate sample size from pilot paired variance before a powered trial. The smoke set is descriptive only.

### Fixed control results

[Recorded rows](../eval/fixtures/research-control-v1.json) cover four clean and two conflicting tasks. The boolean control resolved all 16 returned references but omitted the objection in both conflict cases. Mean required evidence coverage was 88.89%, with 20 retrieval and 66 chat calls at zero API cost. Per-task times are loopback measurements. These six tasks measure retrieval and resolution only.

### Evidence and challenge runs

The [initial evidence rule](../eval/fixtures/research-evidence-v1.json) used 12 retrieval calls, still missing both objections. After inspecting these results we added one explicit challenge search when budget permits. The [revised run](../eval/fixtures/research-challenge-v1.json) used 18 retrieval and 62 scripted chat calls. Required evidence coverage reached 100% on this replay. All 18 returned references resolved. Run `node scripts/compare-research.ts` to compare recorded control and final compact rows with 10,000 paired bootstrap samples. These six cases informed the change and are now regression fixtures. Validate the revised rule on fresh questions before claiming a general improvement. The simulated source stream depends on call order. It tests how far the loop looks, not whether a live query finds the right work. No semantic support score is implied.

## Independent comparisons

* Freeze [ResearchQA](https://huggingface.co/datasets/realliyifei/ResearchQA/tree/bf8a4cfef073ecfc0275c57acf8ca960e4dc79d6) ([2509.00496](https://arxiv.org/abs/2509.00496)) at bf8a4cfef073ecfc0275c57acf8ca960e4dc79d6. Tune on valid.json only. Score test.json in full and excluding the 208 rows whose ID prefix before `-s` appears in validation. Treat prefix grouping as sensitivity only. For [PaperQA2](https://github.com/Future-House/paper-qa/tree/c692d0dfeac4a0296599f7fe21a253a58b7ac12a) and Alexandria use the same first 100 prefix-disjoint test IDs sorted lexically and identical accessible papers. Publish IDs, access failures, recall, conditional precision, abstentions and unconditional accuracy separately.
* [Lacuna](https://github.com/tiptreesystems/lacuna-research-mcp/tree/2efc42285a1c644d77a80a858b121c39ab24df05) discovery only. Fixed ML targets 1706.03762, 2006.11239 and 2005.14165. Compare ID and title ranks separately at five. See [the independent 36-title replay](arxiv-title-search.md) for paired Alexandria results. Never pool live and fixed trials.
* [DeepResearch Bench II](https://github.com/imlrz/DeepResearch-Bench-II/tree/ca2d511449646318535fd88c00790f4e85f18a7f) ([2601.08536](https://arxiv.org/abs/2601.08536)). Start with task 119 only, subject to the [task license](https://github.com/imlrz/DeepResearch-Bench-II/blob/ca2d511449646318535fd88c00790f4e85f18a7f/DATA_LICENSE). Exclude noncommercial tasks 26 and 110. Track GPT-5.5 (excludes 112 and 114) and historical Gemini independently. Keep evaluator prompts, revision, judge and settings in each result. Never use the tuning judge for held-out reports.
* These are pinned comparison targets. The offline score includes no external model runs or live claims about comparator quality. Do not publish unlicensed source texts.

## Memory gate

Use eval/memory-v1.json in event order for fresh, resumed and memory-disabled runs with the same model and budgets. Keep the approved labels fixed during scoring. Require evidence recall ≥95%, correct updates and historical replay ≥95%, stale confirmed claims ≤1%, zero invalid confirmations, disclosures across libraries or resurfacing forgotten claims. Require resumed redundant calls ≤80% of fresh, cost ≤100% and p95 latency ≤110% of fresh. Report unsupported features separately (including 11.0.0 and discovery-only tools). Full session trials belong to THE-2259.

## Recorded scorecard

Run `node scripts/compare-research.ts` on the recorded control and [compact prompts](../eval/fixtures/research-compact-v1.json). Use `node scripts/bench-research.ts` on the matching implementation to run the loop itself. Each row below totals six cases except mean coverage. All are local replays with USD 0 in provider fees.

| Run | Retrieval | Chat | Estimated tokens | Loop ms | Required evidence | Objections found |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 11.0.0 | 20 | 66 | 17,749 | 202 | 88.89% | 0/2 |
| Challenge | 18 | 62 | 18,375 | 188 | 100% | 2/2 |
| Challenge with shorter prompts and deduplicated learnings | 18 | 62 | 17,237 | 382 | 100% | 2/2 |

The final run returned 18/18 resolvable references. Paired mean coverage improved 11.11 percentage points (bootstrap 95% interval 0 to 22.22). Estimated tokens changed by −85 per case (−739 to +570), retrieval calls by −0.33 (−1 to +0.33) and chat calls by −0.67 (−3 to +1.67). Recorded wall time increased by 30 ms per case. Scheduling and startup differ between captures. There is no demonstrated speedup or reliable population effect. Reuse these inputs and per-case rows for THE-1159, THE-1161, THE-1162 and THE-2080. Keep the synthetic coverage metric separate from the following support result.

## Citation verifier v2

Run `node scripts/score-citations.ts` to apply the current policy to the [unchanged v1 scores](../eval/fixtures/citation-scores-v1.json). Run `node --test scripts/citation-calibration.test.ts scripts/citation-verifier.test.ts` for both policies and the parser checks. The [fresh local report](../eval/fixtures/citation-scores-v2.json) used the same pinned FLAN-T5 generator and DeBERTa judge. All 60 original scores, inputs and labels reproduced exactly. The Qwen trials in [the evidence study](evidence-trial.md) are separate.

An explicit title assertion must agree with its cited title metadata or a matching title in the evidence. Conflicting titles, empty evidence and unanchored title assertions fail before inference. Matching a title cannot override the warrant judge. Quoted titles can contain sentence punctuation. Scope, time and ordinary factual assertions still rely on the configured verifier. The calibration cutoff is unchanged. The gate also checks combined and stress negatives and requires at least one supported held-out claim to pass.

| Measurement | v1 | v2 |
| --- | ---: | ---: |
| Unsupported swaps accepted | 3/12 | 0/12 |
| All held-out unsupported accepted | 9/23 | 0/23 |
| Supported originals accepted | 1/1 | 1/1 |
| Stress negatives accepted | 2/11 | 0/11 |

The 0/12 estimate has a 95% Wilson interval of 0–24.25%. It meets the observed 10% target on this replay. It cannot establish broad citation faithfulness. The generator still produced only one correct held-out original.

Additional controls pair each real title with its own passage and the next work in its feed, wrapping within that feed. Each set requires at least 90% positive acceptance and at most 10% swap acceptance. On [48 economics and astronomy feed records](../eval/fixtures/citation-controls-v2.json) the first run passed 47 correct titles and no swaps. It mishandled a trailing ellipsis. After the punctuation fix it passed 48/48 correct titles and 0/48 swaps. The [separate confirmation set](../eval/fixtures/citation-confirm-v2.json) from four additional feeds passed 96/96 correct titles and 0/96 swaps. Work IDs are disjoint across samples. Subject areas can overlap. These are constructed metadata controls, not generated prose.

## Citation verifier v1

**The historical score-only policy failed the 10% target.** Its [frozen report](../eval/fixtures/citation-scores-v1.json) is preserved for comparison. `node --test scripts/citation-calibration.test.ts` checks the labels, split, tie rule and recorded failure. This is a diagnostic for the local verifier. Production uses its configured judge as before.

* The fixed [arXiv metadata sample](../eval/arxiv-titles.json) supplies public titles. Take the first work per primary category in file order, excluding zero-based indices 2 and 7. The first 12 works are calibration, next 12 test and last 3 additional stress cases. No category or work crosses splits. Related categories can overlap semantically.
* Run library_research with one round, one query and the recorded title as the retrieved passage. Quantized FLAN-T5 Small proposes the title greedily (80 new tokens maximum). Loopback JSON handles planning and report formatting. Score the resulting title claim against the title in a fixed sentence template. The label rule accepts exact matches after NFC normalization, lowercasing and removal of nonletters and nonnumbers. These are deterministic bibliographic labels, distinct from the human-reviewed Birch labels.
* Within each split, pair each output with the next work's passage cyclically as a negative control. Score with quantized NLI DeBERTa V3 Small, passage first, claim second, softmax class 1 (entailment). Recheck through the production sentence and citation parser with this local judge injected. Missing passages abstain. The stress slice adds explicit negation and unavailable evidence. Each result contains its original work, cited work, passage, claim, label and score.
* Following the [citation guard study, section 4](https://arxiv.org/html/2607.20527v1), take the ascending unsupported calibration score at rank ceil((n+1) × (1−0.10)), or 1 if the rank exceeds n. Flag scores at or below the cutoff. For 12 swapped negatives, rank 12 gives 0.00958366454525189. Under exchangeability with another unsupported pair the marginal probability of passing is at most 1/13 (7.69%). This is neither a confidence interval for a particular calibration sample nor a guarantee of factual truth. Cyclic swaps are dependent and distribution shift is possible. The observed failure remains in the results with no threshold retuning.
* On the 12 held-out swaps, 3 passed (25%, Wilson 95% interval 8.9–53.2%). On the original held-out outputs only 1/12 titles was exact. The verifier accepted that one and 6/11 incorrect originals, one with score 0.992. Combined, 9/23 unsupported passed, 0/1 supported was flagged, 1/10 accepted was correct, 15/24 decisions matched the labels and 14/24 abstained. Intervals are descriptive given paired works. The stress slice missed 2/11 negatives, including a contradiction. All three missing passages abstained. Do not transfer this threshold to open-ended synthesis or a hosted judge.
* Across 27 works the local loop took 2,834 ms total and 60 first-pass checks took 753 ms, excluding model loading and the parser replay. API cost was USD 0, including USD 0 per exact held-out original. Local compute, electricity and downloads are excluded. No hosted judge or live production model was measured.

### Optional local inference replay

Use Node 24.24.0 with the repo dependencies installed. Run the following PowerShell commands in the checkout. They download public pinned model files and install the optional runtime in a separate, new temporary directory. No API key is needed. After setup the model runner disables remote model loading. Floating-point scores and elapsed time may vary by machine.

```powershell
$dir = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$env:ALEX_EVAL_RUNTIME = $dir
npm install --prefix $dir --save-exact --no-audit --no-fund @huggingface/transformers@3.8.1
if ($LASTEXITCODE){exit 1}
$ErrorActionPreference='Stop'
foreach ($m in @(@('nli-deberta-v3-small','6bc2a55c7c0f7e2bc68de60bb248e523e2612abb','model'),@('flan-t5-small','311454e83bc784267fd7eef5940ee854144abbec','encoder_model','decoder_model_merged'))){
 $target=Join-Path $dir $m[0];New-Item -ItemType Directory -Path "$target/onnx" -Force|Out-Null
 $files=@('config.json','tokenizer.json','tokenizer_config.json')
 if($m[0] -eq 'flan-t5-small'){$files+='generation_config.json'}
 foreach($p in $m[2..($m.Count-1)]){$files+="onnx/$($p)_quantized.onnx"}
 foreach($f in $files){Write-Output "$($m[0])/$f";curl.exe -fsSL --retry 2 --max-time 165 --output "$target/$f" "https://huggingface.co/Xenova/$($m[0])/resolve/$($m[1])/$($f)?download=true";if($LASTEXITCODE){exit 1}}
}
node scripts/bench-citations.ts
```

## Restart smoke comparison

The project owner reviewed the [Birch event outcomes](../eval/memory-v1.json) on 2026-12-30. The [restart replay](../eval/fixtures/resume-results-v1.json) uses that measurement plus a synthetic location to test two objectives with four source anchors. On the research-memory feature checkout run `node scripts/bench-resume.ts`. Each arm starts a fresh Node process using a temporary local library. The interruption throws after round one commits. The script asserts identical confirmed text and evidence IDs across all completed arms. It counts a simulated retrieval as one request and includes loopback chat. Tokens are estimated by the same character rule as the six-case replay. Each arm has depth 3, breadth 2 and up to 40 calls except the one-call limit probe.

| Arm | Calls | Estimated tokens | Loop ms | Confirmed findings |
| --- | ---: | ---: | ---: | ---: |
| Fresh with saving | 14 | 3,362 | 187 | 2/2 |
| Before interruption | 5 | 994 | 72 | 1/2 |
| Incremental continuation | 9 | 2,227 | 134 | 2/2 |
| Memory disabled | 14 | 3,362 | 149 | 2/2 |
| Reuse complete | 0 | 0 | 9 | 2/2 |
| Refresh | 13 | 3,213 | 128 | 2/2 |
| Refresh limited to one call | 1 | 234 | 80 | 0/2, partial |

All arms cost USD 0 in provider charges. Resume reused the measurement, sought the location and ran the counterexample query. Compared with restarting after interruption it saved five calls and 1,135 estimated tokens. Counting the initial work too, the interrupted path took 14 calls, 3,221 tokens and 206 ms. This single scripted run cannot establish p95 latency, general answer accuracy or the full longitudinal gate. The remaining events, including forgetting, are a labelled protocol for THE-2259. The 11.0.0 control has no resume path. No external memory comparator was scored.
