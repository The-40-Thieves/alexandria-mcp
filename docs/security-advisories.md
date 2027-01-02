# Dependency advisory review

Reviewed 2 January 2027 against the npm lockfile. All five findings remain open upstream at the installed versions. These controls reduce exposure. They do not change the affected package versions or waive any scanner checks.

## HTML processing

The runtime dependency `css-select` 7.0.0 comes through LinkeDOM and node-html-parser. Both advisories concern excessive CPU consumption on untrusted documents.

| Finding | Exposure and control | Upstream work |
| --- | --- | --- |
| [CVE-2026-160132](https://github.com/advisories/GHSA-r9qp-v2m4-cxmf), high | Chained sibling selectors. Source adapters use fixed, simple selectors. The extraction deadline also covers selectors used by third parties. | [Sibling caching](https://github.com/fb55/css-select/pull/1995) |
| [CVE-2026-156578](https://nvd.nist.gov/vuln/detail/CVE-2026-156578), high | Repeated descendant traversal. Standard Ebooks looks up paragraphs and links separately. Check tree size before selector work. | [Descendant caching](https://github.com/fb55/css-select/pull/1993) |

The seven HTML adapters and general web extraction run their DOM work in a worker. Each HTML job gets a 5 MiB UTF-8 input limit, a 10 second deadline including queue time and a 256 MiB V8 old-generation setting. This setting is not a cap on native allocations or total process memory. The tree check counts up to 100,000 nodes and 128 levels, including text nodes and excluding the synthetic root. It runs after parsing and before selector queries. The native fast path does not build a JavaScript DOM. It has the same byte limit and deadline.

On timeout the worker terminates, outstanding jobs on it reject and the next job starts a replacement. Worker construction errors propagate. PDFs have a separate 30 second worker deadline. Test the boundary and recovery cases in `src/web/htmlLimits.test.ts`. Recheck both advisories before upgrading the parsers.

## PostgreSQL

[**CVE-2026-142201**](https://security.snyk.io/vuln/SNYK-JS-PGPROTOCOL-23400642), medium, affects `pg-protocol` 1.16.1 through `pg`. It concerns unwanted startup fields in connections built from untrusted data. SQLite is the local default.

Use the shared [connection settings](private-storage.md) for the optional cloud store and the disposable migration verifier. The code validates raw and decoded fields, limits URL parameters, rejects ambient startup overrides, and verifies remote TLS certificates. Keep credentials in trusted server configuration. Never derive a role, database name or startup option from an MCP request. Run `src/pipeline/providers/postgres.test.ts` after changing the driver or configuration.

## Development tools

| Finding | Exposure and control | Recheck |
| --- | --- | --- |
| [CVE-2026-151520](https://github.com/axios/axios/security/advisories/GHSA-5gxj-9r28-x6r4), medium, Axios 1.23.0 | CodSpeed bundles an HTTP client for optional MongoDB tracing. The benchmark configuration clears its server address before plugin import. Alexandria does not pass user URLs to this client. | Check the CodSpeed bundle and the lockfile when upgrading. |
| [CVE-2026-138148](https://security.snyk.io/vuln/SNYK-JS-PICOMATCH-23050693), medium, Picomatch 4.0.7 | Development file selection can mishandle line terminators. The package check inspects the actual dry-run manifest, accepts explicit public files and source-backed build outputs, and rejects unexpected paths. | Verify the [merged upstream fix](https://github.com/micromatch/picomatch/pull/202) in an npm release. |

The distribution check also rejects runtime copies of Axios, Picomatch and the CodSpeed plugin or core. Keep these packages out of the runtime graph.

## Monitoring and verification

Dependabot checks direct and indirect npm dependencies weekly once the configuration reaches the default branch. Update PRs require review. CI runs an npm audit on the lockfile with development dependencies included and fails on high or critical findings. npm and Snyk use different advisory databases. Review both independently.

Run these checks from the repository root with dependencies installed. The Snyk commands require an authenticated CLI and send dependency metadata to the scanner.

```sh
npm run gate
npm run bench
npm audit --include=dev --audit-level=high
snyk test --file=package-lock.json
snyk test --file=package-lock.json --dev
```

No Snyk exception is approved. For each fixed release, verify the installed dependency tree, rerun the checks and record the resolved advisory ID. Any proposed exception needs an owner, supporting evidence, a review date and an expiry before approval.
