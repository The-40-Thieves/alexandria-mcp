# Local retrieval and citation audit

December 30, 2026 · Windows x64 · Node 26 · feature/local-ingestion

## Using the changes

SQLite keeps the original scan and vector ranking defaults. Set `ALEXANDRIA_SQLITE_SEARCH=literal` to accelerate private substring search. Set `ALEXANDRIA_SQLITE_SEARCH=hybrid` to additionally combine word-based BM25 and vector ranks in corpus search. These settings do not change PostgreSQL or Supabase.

The first eligible lookup builds persistent FTS5 indexes. A keyword search builds the trigram index. Hybrid ranking additionally builds a word index. The build is transactional and takes the SQLite write lock. Unsetting the option stops using the indexes. It does not reclaim their space. Triggers keep them synchronized on insert, replacement, expiry and deletion. Short queries still scan. The keyword path tries the first 128 rows in document order, then uses quoted trigram candidates with the original literal predicate if it cannot fill a page. Source policy and retention still apply. Quoted text and percent and underscore characters remain literal.

Use `library_ingest` with the original `source` and `id` and optional `refresh: true` on private SQLite to replace a changed document. Without refresh, an existing ID still skips ingestion. Refresh checks the actual embedding input including title and heading prefixes, within the pinned model profile. It reuses unchanged vectors even after passages move. A library created before input hashes were recorded needs a one-time re-embedding of refreshed documents. A failed embed, conflicting write during inference or failed insertion leaves the prior complete document intact, subject to expiry. A refresh with no usable new chunks leaves the old version in place. Search again after a stale passage error.

## Reproduction

Run from the feature checkout with the pinned Nomic weights already present in `data/models/nomic-ai`. Both scripts use temporary libraries and block fetch. No local generative model, account credentials or paid service are needed.

```sh
node scripts/bench-index-local.ts
node scripts/bench-audit.ts
```

The second command uses the eight checked-in research fixtures alone. With a local recording directory, `node scripts/bench-audit.ts <recording-directory>` also includes previously captured public source pairs and hosted verdicts. It requires the original decisions manifest and matching inputs. Only the recording-enabled run is summarized below. The recordings are outside source control. Neither the hosted verdicts nor the source-recovery queries are newly generated. Avoid checking private artifacts into the repository.

## Literal lookup and refresh

The passage API returned identical ordered results for all 11 cases. One warmup and 13 timed calls per query and mode on 20,000 synthetic passages. Each query requested 10 results. Both arms used the same on-disk database and included policy checks. Times vary with machine load.

| Query | Scan median, ms | Indexed mode median, ms |
| --- | ---: | ---: |
| DOI fragment | 34.33 | 9.55 |
| qubit | 28.50 | 7.78 |
| 100%_cost | 26.92 | 6.50 |
| Japanese substring | 31.60 | 6.48 |
| Missing substring | 56.41 | 6.47 |
| study, present everywhere | 4.39 | 5.50 |

The trigram index added 16,871,424 bytes to an 80,596,992-byte corpus including fixture vectors. Building it took 1.11 seconds. Short terms use the scan in either mode. The common-term slowdown and persistent space cost favor opt-in use.

On a separate five-chunk document with the real Nomic embedder, the first ingest embedded five chunks. An identical refresh skipped inference. One edit re-embedded one chunk and invalidated the old passage reference. Separate tests cover concurrent writers, failed writes, heading-only changes, moved chunks and expiry.

## Paired ranking

The 121-document pool contained 26 fixture documents and 95 public source passages. Each arm used depth 20 with the same eligible documents. Dense retrieval used cosine similarity of at least 0.6. Fusion added reciprocal ranks with constant 60. Each document was a single passage. The table uses held-out queries only. Each timing is the median across query medians of five timed runs after one warmup, excluding embedding and index construction.

| Slice | Ranker | Recall@5 | nDCG@10 | Median ms | p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 6 multi-document questions | Dense | 1.000 | 1.000 | 6.62 | 6.81 |
| 6 multi-document questions | BM25 | 1.000 | 0.682 | 0.32 | 0.58 |
| 6 multi-document questions | Hybrid | 1.000 | 0.989 | 7.16 | 7.42 |
| 69 public source lookups | Dense | 1.000 | 1.000 | 7.69 | 10.53 |
| 69 public source lookups | BM25 | 1.000 | 1.000 | 1.85 | 2.72 |
| 69 public source lookups | Hybrid | 1.000 | 1.000 | 9.49 | 11.70 |

Hybrid minus dense nDCG on the six fixtures was −0.0108 with a paired 95% bootstrap interval of [−0.0217, 0] and a two-sided sign-flip p-value of 0.504. The benchmark uses 5,000 seeded resamples. Public lookups ask which passage a generated claim came from. They measure source recovery even if a claim overstates its source. The perfect scores show a ceiling on this task. They do not imply perfect open-ended search. Keep dense ranking as the default.

## Citation replay

A manifest check verified 370 pairs and 804 recorded judgments. The recorded Jev and Decision 2 combination with Sol on disagreements rejected five supported pairs and approved ten unsupported pairs across the mixed set. The grounded-answer slice has 95 original claims, one per work. The new split is deterministic by work, 26 development and 69 held. It is a retrospective split of a previously inspected set.

Among the 69 held claims the judges retained 55 of 55 supported claims and approved seven of 14 unsupported claims. All seven were shared approvals. Seven misses among 57 shared approvals gives a Wilson 95% interval of 6.1–23.2% for that conditional rate. Six of the ten original full-set misses had borderline prior labels.

With a one-third development review budget, the development-only selector chose 0.60 for the lower of two support probabilities. It flagged four held approvals, including only one of the seven misses. A deterministic sample of ten unflagged agreements included three additional misses. Flagging creates a review queue and never changes ground truth. Keep this diagnostic offline. The recorded replay cannot establish effectiveness of new prompt wording, which would require fresh inference and independent labels.

## Exports

BibTeX collision resolution happens after DOI content negotiation. Stable identity suffixes distinguish colliding works and the formatter preserves already unique keys. RIS removes embedded line boundaries in field values. Tests include duplicate preferred entries, non-Latin identifiers, reordered records and multiline inputs.
