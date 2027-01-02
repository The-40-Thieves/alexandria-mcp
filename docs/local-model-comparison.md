# Alexandria local model comparison

30 December 2026 · Windows · Local inference only · No change to model defaults

## Decision for the next trial

Use Qwen3.5 4B Q4_K_M for routine local research when the GPU is shared with desktop apps. Use 9B when reviewing difficult claims. Keep the deterministic title check. For a CPU-first verifier, try the current DeBERTa-v3-small with a 0.5 screening threshold and require a second yes from Qwen3.5 9B before approving a claim. A claim that fails either stage needs review. No paid API or production deployment is required for this trial.

On 300 separate examples, this two-stage rule accepted 72 of 100 supported claims and 15 of 200 unsupported claims, including zero explicit contradictions. It would send 119 claims to the GPU. That is four more correct approvals and thirteen fewer false approvals than the current Small model with a separately calibrated prose threshold. A 7.5% observed false-accept rate has a descriptive 95% Wilson interval of about 4.6–12.0%. Evaluate on real Alexandria answers with independent labels before adopting a 10% production guarantee.

## What fits on this PC

Intel Core i9-10900K, 10 cores / 20 threads, 64 GiB RAM. NVIDIA RTX 3080, 10,240 MiB VRAM, driver 621.47. Around 6.6 GiB GPU memory and 24 GiB physical RAM were available at preflight. Tests used llama.cpp b13815, CUDA 12.4, Q4_K_M text inference, one slot, 4,096 context, flash attention, thinking disabled and greedy decoding. Every layer was offloaded to this GPU. No vision projector was loaded.

| Model | Layers on GPU | Extra VRAM, GiB | Decode tokens/s | Public positives /50 | Public false approvals /100 | Synthetic positives /20 | Synthetic false approvals /40 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen2.5 3B Instruct | 37/37 | 2.34 | 211 | 40 | 9 | 18 | 1 |
| Qwen3.5 0.8B | 25/25 | 0.81 | 481 | 32 | 6 | 16 | 3 |
| Qwen3.5 2B | 25/25 | 1.52 | 298 | 42 | 14 | 20 | 3 |
| Qwen3.5 4B | 33/33 | 3.02 | 157 | 46 | 12 | 20 | 1 |
| Qwen3.5 9B | 33/33 | 5.22 | 105 | 44 | 10 | 20 | 0 |

VRAM is the difference in total device use before startup and after a warm response. Other apps affect it. Speed is the model's decode timing for one 100-token response. It excludes prompt processing. The verifier numbers below include prompt processing and local HTTP overhead for Qwen. Loading time is excluded.

With 16,384 context configured, both 4B and 9B found a single embedded value in a 7,246-token synthetic passage. The 4B run took 1.15 s and finished at 6,704 MiB total device use. The 9B run took 4.87 s and finished at 8,837 MiB. This is a memory and lookup check, not a full-window reasoning evaluation.

### Newer releases and memory limits

[Qwen4 35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) includes additional n-gram embeddings and multi-token prediction weights. Three billion active parameters do not describe its storage requirement. The two [Unsloth UD-Q4_K_M shards](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q4_K_M) total 35.18 GB, or 32.77 GiB. Hybrid CPU/GPU loading may fit after freeing RAM and checking runtime support. Do not count on desktop headroom at the observed load. [Qwen3.8 27B](https://huggingface.co/Qwen/Qwen3.8-27B) has a [16.56 GB quantization](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/tree/main) and is the more practical offload experiment. [Qwen3.8 Flash Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) is much larger. None of these three models was run. The tested [4B](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF) and [9B](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF) are community conversions of the [official Qwen3.5 series](https://huggingface.co/Qwen/Qwen3.5-9B).

## Citation verification

Alexandria's local citation experiment uses FLAN-T5-small to generate title claims and DeBERTa-v3-small for entailment. The installed Qwen2.5 3B is the local evidence-trial model. These roles are distinct from the configurable server judge. For prose, each CPU model used the same calibration procedure on 60 unsupported pairs. The threshold is the 55th smallest score. Only a strictly higher score passes. The other 30 calibration examples are positives. The title threshold is unsuitable for general prose. Applying Small's title threshold directly would have accepted 31 of 100 unsupported examples in the first sample.

| CPU judge | Supported /50 | False approvals /100 | Synthetic supported /20 | Synthetic false /40 | Median ms | Peak process MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DeBERTa-v3-small, current | 35 | 12 | 19 | 6 | 21.7 | 582 |
| DeBERTa-v3-xsmall | 37 | 9 | 18 | 7 | 16.5 | 457 |
| DeBERTa-v3-base | 29 | 9 | 15 | 5 | 32.3 | 724 |
| DeBERTa-v3-large | 39 | 8 | 18 | 2 | 108.9 | 1,523 |
| MoritzLaurer xsmall binary | 43 | 18 | 20 | 11 | 16.3 | 502 |
| Vectara HHEM 2.1 Open | 31 | 10 | 11 | 1 | 73.4 | Unmeasured |

The five DeBERTa runs used quantized ONNX on Transformers.js 3.8.1. [HHEM](https://huggingface.co/vectara/hallucination_evaluation_model) used its published prompt and first-token classifier with the official Safetensors weights, PyTorch CPU and six threads. The larger DeBERTa and HHEM processes overlapped briefly, so treat timings as indicative. The [binary model](https://huggingface.co/MoritzLaurer/DeBERTa-v3-xsmall-mnli-fever-anli-ling-binary) explicitly lists FEVER training. This public comparison may also reflect previous exposure by other models. The 60 constructed claims stress numbers, scope, conditions, causality, dates and attribution.

## Separate confirmation

These 300 examples use fresh claim IDs, claims and passages. Each row was scored against 100 supported, 100 insufficient-evidence and 100 contradictory cases. The first five rows use individual models. The final rows are paired replays on those same 300 cases. Each replay requires a CPU score above 0.5, then a GPU yes. Times for individual models are measured medians. Times for paired rows are estimated means using the recorded calls. There was no deployed routing change.

| Policy | Supported accepted /100 | Insufficient accepted /100 | Contradictions accepted /100 | False approval rate | GPU calls | ms/claim |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DeBERTa Small | 68 | 22 | 6 | 14% | 0 | 17 |
| DeBERTa XSmall | 70 | 18 | 5 | 11.5% | 0 | 16 |
| Qwen2.5 3B | 71 | 16 | 2 | 9% | 300 | 38 |
| Qwen3.5 4B | 84 | 21 | 4 | 12.5% | 300 | 114 |
| Qwen3.5 9B | 83 | 19 | 2 | 10.5% | 300 | 126 |
| Existing Small + 3B | 65 | 12 | 0 | 6% | 119 | 35 |
| Small + 4B | 73 | 15 | 1 | 8% | 119 | 64 |
| Small + 9B | 72 | 15 | 0 | 7.5% | 119 | 70 |
| XSmall + 3B | 67 | 11 | 1 | 6% | 112 | 33 |
| XSmall + 4B | 75 | 15 | 3 | 9% | 112 | 61 |
| XSmall + 9B | 75 | 14 | 1 | 7.5% | 112 | 66 |

The XSmall 4B and 9B pairs recovered the same number of supported cases. The 9B pair approved three fewer unsupported cases. These are small differences. The current 3B is a good conservative option when speed or avoiding false approvals matters more than recall. The comparison is about verification and copying. It does not rank full reports or general writing quality.

## Titles and source identity

The frozen 60-pair verifier sample has only one supported held-out original. All six classifiers retained it and the deterministic check rejected all held-out swaps. The [96-work confirmation](../eval/fixtures/citation-confirm-v2.json) is more informative. With their own calibrated title cutoffs, the models had the following results. No threshold was optimized on these works.

| Judge | Correct accepted /96 | Swaps accepted before guard /96 | Swaps accepted after guard /96 |
| --- | ---: | ---: | ---: |
| DeBERTa-v3-small | 96 | 22 | 0 |
| DeBERTa-v3-xsmall | 86 | 0 | 0 |
| DeBERTa-v3-base | 96 | 28 | 0 |
| DeBERTa-v3-large | 96 | 5 | 0 |
| MoritzLaurer xsmall binary | 87 | 0 | 0 |

XSmall sacrifices too many correct titles to justify a global switch. For bibliographic fields prefer copying authoritative metadata directly. On the 27-title generation task, FLAN-T5-small produced 5 exact titles with the old prompt and 7 after explicitly requesting only the title. FLAN-T5-base produced 2 and 12. The five Qwen chat models all failed the bare prompt's exact-output rule, often due to extra prose. All five copied 27/27 with a strict system instruction. On the 12 held-out originals the corresponding strict-prompt counts were 1, 4 and 12 for Small, Base and each Qwen respectively. Matching uses the established normalized title metric. This measures copying a provided field and response formatting.

## Evidence and limitations

The [machine-readable report](../eval/fixtures/local-model-comparison.json) includes model revisions, split IDs, timing samples summarized by model, two-stage outcomes and longer-input checks. The [public NLI-FEVER conversion](https://huggingface.co/datasets/pietrolesci/nli_fever) uses the short claim in premise and the evidence in hypothesis. The script passes evidence first. The labelled dev split supplied 90 calibration, 150 exploratory and 300 separate confirmation items, balanced by label with no repeated claims or evidence. The public test split has hidden labels. Sample selection is deterministic rather than random. Only the two lightweight CPU variants and 3B, 4B and 9B went through the 300-example confirmation. See the [original verifier protocol](research-evaluation.md#citation-verifier-v2). A separate community MNLI conversion lacked tokenizer.json and was excluded. All timing estimates are specific to this hardware and short examples. Long-context tests used one synthetic fact each.

No provider credits, private corpus data, production settings or release channels were used. The existing Qwen weights and server configuration were preserved.
