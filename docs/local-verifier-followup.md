# Local verifier follow-up

30 December 2026 · Windows · Qwen3.5 4B synthesis and 9B review · no hosted deployment

## What changed

- The local parser keeps trailing citation markers and dotted initialisms with the preceding text. Three generated answers exposed those boundary cases.
- DeBERTa-v3-small still forwards scores above 0.5. For scores from 0.1 through 0.5, Qwen also reviews a claim when at least six distinct terms and at least 60% of its distinct terms occur in the passage body. A term is a lowercased sequence of at least four letters or digits. Title-only overlap cannot open this extra path. Overlap alone can never approve a citation.
- The new prompt checks the specific subject, level of certainty, direction of explanation and limits on a result. It allows compression and equivalent language. Qwen must still affirm both entailment and preservation of qualifications. The existing title veto, untrusted-data boundaries and failure behavior remain active.
- If the first review passes and a scope cue is present, a second 9B call compares wording about the same finding. A reported increase in certainty, broader scope or change in attribution must include matching excerpts. Unmatched excerpts yield a review-required rejection. A cue by itself never disqualifies a claim. This check does not apply to isolated title metadata.

The previous 46 answers served as development material for wording trials. The chosen wording rejected six of 39 supported claims and missed one of seven flagged claims, compared with seven and two previously. The expanded set was also used for tuning once we saw the first results. Neither set is an untouched test of the final rule.

## Sampling and labels

Alexandria ran `library_answer` with actual local synthesis on entries 9–24 of each of six frozen arXiv feeds. No paper ID, title or abstract repeats across the earlier and expanded sets. The local adapter fixes retrieval and routing. Generation ran with verification off to retain unsupported claims for review. The 96 new answers include one with no citation marker (0705.0418v1). That answer counts toward coverage but has no claim/passage decision. All 95 cited answers each have a single marker.

The [labels](../eval/fixtures/qwen-verifier-labels.json) were recorded before scoring the new answers. Assistant review compared each statement to its title and abstract. It did not judge whether the source itself was correct. A claim was flagged for a material change in scope, certainty, subject, attribution or direction. Eight judgments have a borderline flag. The independent labels needed for a formal guarantee still require human review. The three punctuation cases are identified separately because they informed the parser changes.

For each cited original, the scorer also uses the work seven positions later in the same subject, wrapping around. Another 24 matched pairs use deliberately written faithful and strengthened claims for the same source. These are constructed wording tests. Count each group separately. The source swaps and controls reuse works and cannot be treated as independent evidence of false approval rates.

## Results

The paired run has 238 decisions per version. Each entry counts errors, so lower is better.

| Group | Pairs | Prior | Revised |
| --- | ---: | ---: | ---: |
| Supported generated answers rejected | 76 | 25 (32.9%) | 20 (26.3%) |
| Unsupported generated answers approved | 19 | 9 (47.4%) | 6 (31.6%) |
| Same-subject source swaps approved | 95 | 0 | 0 |
| Faithful controls rejected | 24 | 2 | 6 |
| Strengthened controls approved | 24 | 0 | 0 |

On the generated answers, 12 false rejections were corrected and seven appeared. Five unsupported approvals were corrected and two appeared. One rejection (cond-mat/9501110v1) was deferred for an untraceable excerpt. It counts as blocked, without a confirmed semantic diagnosis. Five of six remaining unsupported approvals carried a borderline label. The other one confused which object was being stopped (1405.7801v2). Excluding the eight borderline cases gives 4/11 unsupported approvals before and 1/11 after. Excluding only the three punctuation cases gives 23 to 20 false rejections out of 74 and 9 to 5 unsupported approvals out of 18.

Qwen reviewed 79 of 95 originals before and 90 after. These counts measure referrals, and a referral can involve two model requests. Median elapsed time per original increased from 642 to 1,176 ms. The unchanged exact-title path also accepted 96 correct title references and blocked 96 mismatches in a separate check.

The first revision without focused review let 11 of 19 unsupported originals through and rejected 14 of 76 supported originals. Adding a broad second check gave 9 and 22 respectively. The final revision narrowed noisy triggers and explicitly asked for equivalent wording. The controls continue to show a regression on faithful paraphrases. These figures describe this tuning sample only. They do not establish a release threshold, a conformal guarantee, or performance on multi-source reports.

## Separate wording check

The [scope fixture](../eval/fixtures/qwen-verifier-scope.json) uses 20 examples from the earlier model comparison and 12 newly written examples. Each has one supported paraphrase, one unsupported inference and one contradiction, in that order. These run through the two verifier rules directly without citation parsing. The new examples were written after freezing the last prompt and scored once. They are synthetic, with assistant labels.

| Split | Faithful rejected, prior → revised | Unsupported approved | Contradictions approved |
| --- | ---: | ---: | ---: |
| Archived, 20 per group | 2 → 4 | 0 → 1 | 0 → 0 |
| Additional, 12 per group | 1 → 2 | 0 → 0 | 0 → 0 |

The new incorrect approval inferred ownership from a loan. The newly rejected paraphrases concern Sunday parking permits, who borrowed a portrait and a noncausal association. These regressions argue against promoting the revised rule beyond local experiments.

## Replay on the provisioned workstation

Use `npm run bench:qwen:expanded` to verify the [archived results](../eval/fixtures/qwen-verifier-expanded.json) against the label and scope hashes. It recomputes both sets of decisions’ summary counts from 238 saved pairs and reports scope errors for 96 cases. The historical timings include model loading on the first call. The replay has no model, network, or local data requirements.

## CPU reference

With eight threads on the i9-10900K, zero GPU layers and both KV and operation offload disabled, the local Q4_K_M models measured as follows. These are two short llama.cpp repetitions per model. VPS throughput and end-to-end response rates remain unmeasured.

| Model | 256-token prompt, tokens/s | 32-token generation, tokens/s |
| --- | ---: | ---: |
| Qwen3.5 4B | 82.93 | 8.21 |
| Qwen3.5 9B | 40.21 | 5.58 |

Run `llama-bench.exe -m <GGUF> -t 8 -dev none -ngl 0 -nkvo 1 -nopo 1 -p 256 -n 32 -r 2 -o json` separately for each model. The current launcher loads one model at a time, starts a Windows executable and restricts verification to IPv4 loopback. Linux would need a compatible native executable and updated launcher paths. Keep the caller and model server on the same private host.
