# Local evidence trial 2

Frozen before generation. Run node scripts/bench-grounded.ts against a loopback llama.cpp server. Use Qwen2.5 3B Instruct, Q4_K_M, greedy decoding, eight slots, temperature zero, pinned local model. No provider keys. Do not tune using the scored rows.

## Protocol

* Generate 32 pilot questions on separate topics and IDs for the variance estimate. For the paired recall gain, half of the pilot gains are 0.5 and the remainder zero. Sample variance 0.06452 yields ceil((1.96+0.84)^2 × variance / 0.05^2) = 203. Freeze 224 new questions for a two-sided 5% test with the 80% power target under the planning approximation. This is a controlled synthetic test, with repeated templates. Do not infer external validity or statistical independence of real source collections.
* Each question has two supporting records. Direct search supplies one. Simulated citations make a second available on half the cases. Other graph responses include misses, duplicates and outages. Rotate cited-by and reference directions. Use the production expansion, deduplication and selection functions, with three read slots and a separate injected objection. Limit all arms to one direct lookup and up to four graph lookups. Record retrieval separately from model exposure.
* Run direct, graph, graph with weak contradiction, and graph with stance hints. Include a stance plus contradiction arm. Hold the question and grades fixed. A signed-off conflict run must lose no previously correct answer, must retain every objection in a review trace, and must preserve clean evidence. Compare with the same clean questions before protection. Inspect changes in the numeric outputs as well as paired success rates. Only ship automatic stance when accuracy improves without increasing unsupported citations.
* A separate, frozen scorer uses closed-world triples from a fixture ledger, independent of the prompt and model. Only one numeric answer and one in-range citation are valid. The cited record must positively assert exactly the requested topic, measure and value. Validate the scorer on disjoint true, swapped, negated, absent and wrong-value cases, then separately on held-out controls. Require an upper Wilson 95% bound below 10% on unsupported acceptance. Report exact accuracy, strict supported accuracy, faithfulness among parseable answers, abstentions and malformed outputs. Require at least +5 percentage points mean gold recall, with positive lower paired interval and no decrease in supported accuracy or conditional faithfulness. Use 10,000 paired bootstrap draws seeded 1164. This narrow oracle does not replace general prose evaluation or rehabilitate the previously failed NLI model.

## Confirmation protocol, registered after trial 2

Trial 2 failed its strict gate. The agent generated grouped citations that the one-reference format rejected, and identical prompts had small batch-dependent differences. Keep all those failures. The confirmation uses new topics, identifiers and four-digit answers with the same ledger design and thresholds. Count the grouped markers that Alexandria already accepts. Every reference must support the answer. Mixed, missing and out-of-range references fail. Ask explicitly for one or more supporting sources. Disable prompt caching, use one slot and serialize independent calls to remove concurrent scheduling as a confounder. Keep both the original and new results. Use --confirm with both scripts. Score every row with the same strict positive fact rule. Check the review trace and byte-for-byte identical trusted inputs for every injected contradiction. Keep the two experiments separate.

## Reproduction and boundaries

Use the pinned [Qwen weights](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/tree/7dabda4d13d513e3e842b20f0d435c732f172cbe) qwen2.5-3b-instruct-q4_k_m.gguf with llama.cpp b13815 Windows CUDA 12.4 on an RTX 3080. Run llama-server on loopback only with -ngl 99 -a qwen-local --no-webui and set LOCAL_EVAL_PORT to its port. Trial 2 used -np 8 -c 12288. Confirmation used -np 1 -c 2048 --no-cache-prompt --no-cont-batching. Run node scripts/bench-grounded.ts then python scripts/report-grounded.py from the repo root. Repeat with --confirm on both commands against the single-slot server. Stop the server after scoring. Both trials ran locally with no API charges. The benchmark calls the real graph and selection helpers, with simulated provider edges and a constrained question prompt. The separate answer and research tests check the actual tool integration on loopback. This does not measure live graph coverage or free-form report truth.

The scorer compares the predicted count with the requested fact and separately checks every cited assertion against the independent fixture ledger. The 64 held-out control groups exercised swapped topic, negation, absent row, wrong value and wrong measure. All negative controls were rejected. Taking the group as the unit, 0/64 groups had an unsupported acceptance (Wilson upper bound 5.66%). These checks validate the oracle within this generated grammar only. No conclusions about the reliability of a general judge follow.

## First run

In 33.54 seconds, 1,120 responses. Direct 180/224 supported, graph 172/224 and graph with objection 172/224. Conditional faithfulness rose from 80.36% to 89.12%, but 31 graph outputs failed the strict single-marker format. Two initially correct answers were lost when replayed with an identical protected prompt under parallel execution. Stance was 101/224 clean and 98/224 on conflicts. Trial 2 failed. See eval/fixtures/grounded-v2.json. The controls below use a different preregistered format and independent answers.

## Confirmation

All 1,120 responses in 81.05 seconds. One malformed answer in each non-stance arm, 15 in each stance arm, no explicit abstentions. Conditional faithfulness counts correct source support among parsed outputs. Strict grounded success requires both the right count and valid support, counting every malformed answer as a miss.

| Arm | Correct / 224 | Grounded / 224 | Faithful / parsed | Mean evidence chars | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct | 179 | 179 | 179/223 | 123.8 | 27,865 |
| Graph | 200 | 199 | 199/223 | 136.5 | 28,631 |
| Graph plus weak objection | 200 | 199 | 199/223 | 136.5 | 28,631 |
| Graph plus stance | 127 | 125 | 125/209 | 169.5 | 29,371 |
| Graph plus stance and objection | 127 | 125 | 125/209 | 169.5 | 29,371 |

Graph retrieval and exposure rose from 224/448 to 336/448 (paired gain 25 points, 95% interval 21.88 to 28.35). The fixture deliberately supplies a missing edge in half of cases. The graph preserved every correct direct answer and gained 8.93 points in grounded success (5.36 to 12.95). One correct number had inadequate citation support. Keep expansion opt-in. This passes the controlled threshold only. A comparison of provider coverage in the wild would need separately judged live sources.

All 224 objections were available in review metadata. None changed an answer. This checks the selection boundary after retrieval, not whether adversarial ranking can displace a good source before selection. Stance lowered grounded success by 33.04 points (−39.29 to −26.79). Keep stance in evidence inspection only, disabled for automatic prompting. Raw rows are in eval/fixtures/grounded-confirm.json.

## Interpreting detailed output

Given clear A or B evidence, tier D, withdrawn and lowest-source-tier records stay in reviewOnly, with untrusted status, work IDs and cue locations. This can withhold relevant web material. Inspect the underlying work before drawing conclusions about a conflict. Without stronger evidence the existing withdrawn-text exclusion and verification rules continue to apply. Answer evidence.claims and research reportTrace distinguish generated text and explicitly labeled inferences. A citation marker alone is not a verification verdict. Locations use UTF-16 offsets in the retrieved excerpt. Only a unique complete sentence is labeled literal. Paraphrases show the excerpt or work, and missing references remain unanchored. Research claims retain their separate exact evidence anchors. Review excerpts themselves are not persisted in the trace.
