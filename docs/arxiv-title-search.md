# arXiv title lookup benchmark

December 30, 2026 · Live paired test · Node 26.12.1

**Quoted title search ranked the intended paper first for all 36 titles.** Ordinary search ranked it first for 22 and found it in the top five for 28. Quoting moved six lower-ranked papers to first place and recovered eight misses. No target fell in rank.

| Measure | Original all-field search | Quoted title search |
| --- | ---: | ---: |
| First result | 22/36 (61.1%) | 36/36 (100%) |
| Within five | 28/36 (77.8%) | 36/36 (100%) |
| Mean reciprocal rank @5 | 0.6782 | 1.0000 |
| Median request time | 911 ms | 177.5 ms |
| 95th percentile, nearest rank | 2164 ms | 257 ms |
| HTTP calls | 36 | 36 |
| Request errors | 0 | 0 |

Use double quotes for known titles. Keep the broader search for topics and incomplete titles. The timing difference is descriptive and could reflect caching, result sizes and network conditions.

## Results by publication year

| Year | Papers | Original first | Quoted first | Original top five | Quoted top five |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2016 | 6 | 5 | 6 | 5 | 6 |
| 2018 | 6 | 3 | 6 | 5 | 6 |
| 2020 | 6 | 5 | 6 | 5 | 6 |
| 2022 | 6 | 3 | 6 | 5 | 6 |
| 2024 | 6 | 1 | 6 | 3 | 6 |
| 2026 | 6 | 5 | 6 | 5 | 6 |

The original top-five misses were [1601.00239](https://arxiv.org/abs/1601.00239), [1801.00253](https://arxiv.org/abs/1801.00253), [2009.02301](https://arxiv.org/abs/2009.02301), [2201.00281](https://arxiv.org/abs/2201.00281), [2403.00661](https://arxiv.org/abs/2403.00661), [2405.01211](https://arxiv.org/abs/2405.01211), [2409.02329](https://arxiv.org/abs/2409.02329), [2611.03235](https://arxiv.org/abs/2611.03235).

## What the comparison measures

This is a known-paper lookup test. The input is the complete title from arXiv metadata. A hit requires the expected arXiv ID after the adapter strips the version suffix. A similar title or a different paper with the same name does not count. Both arms ask for five results in relevance order. Reciprocal rank is 1 divided by the position of the target, or zero outside the top five.

The [arXiv API manual](https://info.arxiv.org/help/api/user-manual.html) documents field-specific phrase queries. The adapter sends unquoted input through the original `all:` path. A complete phrase wrapped in straight or curly double quotes selects `ti:"…"`. It also accepts an explicit `ti:"…"` query. A title miss returns an empty result set without a second, broader request. A phrase can also match a longer title, so callers should still check the returned ID.

## Sample and execution

* Fixed 36 paper IDs before running either search. Used January, March, May, July, September and November of 2016, 2018, 2020, 2022, 2024 and 2026. For each two-digit year YY the six five-digit serials are 127, 493, 1043, 1507, 2161 and 3053 respectively plus 7 × YY. All 36 IDs resolved in one metadata batch. The earlier three demonstration papers were excluded.
* Sorted the frozen sample by ID. Alternated which arm ran first. Used one request at a time with a 3.1-second gap between starts, including retries, following [arXiv’s usage terms](https://info.arxiv.org/help/api/tou.html). Timings exclude deliberate waits between queries and include network effects. They represent one run.
* Scored the same 36 titles from 29 primary categories on both arms. This is a small systematic sample of exact titles. It does not measure broad topic relevance, author search, paraphrases or version-specific citation resolution.
* Separately exercised 20 unquoted, partial-quote and mixed inputs with a mocked transport and compared their request URLs byte for byte with the previous behavior. An in-memory MCP client also confirmed the two field choices and normalized paper ID.

## Reproduce

From the project root with dependencies installed, run the following command once. Avoid concurrent arXiv jobs during the live run. Upstream results can change over time.

```sh
node scripts/bench-arxiv-titles.ts > arxiv-title-run.jsonl
```

Each line contains the expected ID, request order, ranked IDs, elapsed milliseconds and call count. A null rank means the ID was absent from the top five. An error field means the request failed. Keep errors separate from retrieval misses.

[Fixed titles and IDs](../eval/arxiv-titles.json) · [Paired results](../eval/fixtures/arxiv-title-results.jsonl) · [Benchmark script](../scripts/bench-arxiv-titles.ts)
