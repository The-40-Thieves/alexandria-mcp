# Dependency advisory review

Reviewed 2 January 2027 against the npm lockfile. All five lockfile findings remain open upstream at the installed versions. A sixth entry covers `domutils`, which is patched in the lockfile but not in npm installs of the published package. These controls reduce exposure. They do not change the affected package versions or waive any scanner checks.

## HTML processing

The runtime dependency `css-select` 7.0.0 comes through LinkeDOM and node-html-parser. Both advisories concern excessive CPU consumption on untrusted documents.

| Finding | Exposure and control | Upstream work |
| --- | --- | --- |
| [CVE-2026-160132](https://github.com/advisories/GHSA-r9qp-v2m4-cxmf), high | Chained sibling selectors. Source adapters use fixed, simple selectors. The extraction deadline also covers selectors used by third parties. | [Sibling caching](https://github.com/fb55/css-select/pull/1995) |
| [CVE-2026-156578](https://nvd.nist.gov/vuln/detail/CVE-2026-156578), high | Repeated descendant traversal. Standard Ebooks looks up paragraphs and links separately. Check tree size before selector work. | [Descendant caching](https://github.com/fb55/css-select/pull/1993) |

The seven HTML adapters and general web extraction run their DOM work in a worker. Each HTML job gets a 5 MiB UTF-8 input limit, a 10 second deadline including queue time and a 256 MiB V8 old-generation setting. This setting is not a cap on native allocations or total process memory. The tree check counts up to 100,000 nodes and 128 levels, including text nodes and excluding the synthetic root. It runs after parsing and before selector queries. The native fast path does not build a JavaScript DOM. It has the same byte limit and deadline.

On timeout the worker terminates, outstanding jobs on it reject and the next job starts a replacement. Worker construction errors propagate. PDFs have a separate 30 second worker deadline. Test the boundary and recovery cases in `src/web/htmlLimits.test.ts`. Recheck both advisories before upgrading the parsers.

### domutils in npm installs

LinkeDOM 0.18.15 requires `htmlparser2` 10, which requires `domutils` 3. Version 3.2.2 has six advisories, two high and four medium, all fixed in 4.1.0. No patched 3.x release exists. The `overrides` entry in `package.json` selects 4.1.2 for this repository and the Docker image. npm ignores a dependency's overrides, so people who install the package from npm still get 3.2.2 and `npm audit` reports it.

Evidence from 2 January 2027: LinkeDOM uses only the `htmlparser2` parser. V8 call coverage of the extraction worker in a clean npm install, over six real and synthetic pages, loaded `domutils` 3.2.2 and recorded no calls to its functions. The depth limit rejected two of the six after parsing. This is not proof for every document.

| Exception | Terms |
| --- | --- |
| Scope | `domutils` 3.2.2 through LinkeDOM in npm installs only. No scanner ignore rule is configured. |
| Owner | Project owner, approved 2 January 2027 |
| Review | 1 February 2027, or when LinkeDOM releases [the parser upgrade](https://github.com/WebReflection/linkedom/pull/380), whichever is first |
| Expiry | Publication of 12.0 or 31 March 2027, whichever is first |

When LinkeDOM releases the upgrade, raise its minimum version, remove the override and confirm the result with a clean install of the packed tarball. If the exception expires first, compile LinkeDOM and Defuddle into the extraction worker and ship their license notices. A trial build of that option installed with no `npm audit` findings. An npm shrinkwrap does not help because npm 11 and 12 leave it out of the package. npm 12 also refuses to bundle a dependency that has an override.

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

The `domutils` exception above is the only one approved. For each fixed release, verify the installed dependency tree, rerun the checks and record the resolved advisory ID. Any proposed exception needs an owner, supporting evidence, a review date and an expiry before approval.
