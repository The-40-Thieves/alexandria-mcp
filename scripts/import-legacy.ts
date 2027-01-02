import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { indexProfile } from '../src/pipeline/providers/index.ts';
import { corpusPath, embedLocal, LOCAL_INDEX_ID } from '../src/pipeline/providers/local.ts';
import { listSources } from '../src/sources/registry.ts';
import { empty } from '../src/tools/privateMemory.ts';
import { digest } from '../src/tools/researchClaims.ts';
import { requireLocalResearch } from '../src/tools/researchMemory.ts';
import { populate } from './migrate.ts';

const metadata = z.object({
  source: z.string().min(1),
  sourceId: z.string().min(1),
  title: z.string(),
  authors: z.array(z.string()),
  year: z.number().optional(),
  language: z.string().optional(),
  section: z.string().optional(),
  chunkIndex: z.number().int().nonnegative(),
  totalChunks: z.number().int().positive(),
  qualityScore: z.number(),
  license: z.string().optional(),
  attribution: z.string().optional(),
  expiresAt: z.string().optional(),
  url: z.string().optional(),
  cluster: z.string().optional(),
});
const shape = z.object({
  library: z.string().min(1),
  rows: z.array(z.object({ mcp_name: z.string(), content: z.string().min(1), metadata })),
});
export async function importLegacy(input: unknown, confirm?: string) {
  requireLocalResearch();
  const data = shape.parse(input);
  const file = corpusPath();
  if (
    data.library !== process.env.ALEXANDRIA_LIBRARY ||
    indexProfile().model !== LOCAL_INDEX_ID ||
    process.env.VECTOR_STORE_PROVIDER !== 'sqlite'
  )
    throw Error('Require matching library scope and local SQLite embedding profile');
  if (existsSync(file)) throw Error('Choose a fresh local directory');
  const registry = new Map(listSources().map((r) => [r.name, r]));
  const skipped = { restricted: 0, expiring: 0, scope: 0, attribution: 0 };
  const seen = new Set<string>();
  const rows = data.rows.flatMap(({ mcp_name, content, metadata: m }) => {
    const src = registry.get(m.source);
    if (mcp_name !== 'library-' + m.source) {
      skipped.scope++;
      return [];
    }
    if (
      !src?.supportsIngest ||
      !['allowed', 'attribution'].includes(src.ingestPolicy ?? 'allowed')
    ) {
      skipped.restricted++;
      return [];
    }
    if (m.expiresAt !== undefined) {
      skipped.expiring++;
      return [];
    }
    if (src.ingestPolicy === 'attribution' && !m.attribution) {
      skipped.attribution++;
      return [];
    }
    const key = JSON.stringify([mcp_name, m.sourceId, m.chunkIndex]);
    if (seen.has(key) || m.chunkIndex >= m.totalChunks) throw Error('Ambiguous citation anchor');
    seen.add(key);
    if (m.url) {
      const u = new URL(m.url);
      if (
        !['http:', 'https:'].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.search ||
        u.hash
      )
        throw Error('Provide sanitized canonical source URLs');
    }
    return [
      {
        namespace: mcp_name,
        doc: m.sourceId,
        ordinal: m.chunkIndex,
        metadata: m,
        body: content,
        expires: null,
      },
    ];
  });
  const preview = {
    library: data.library,
    destination: file,
    passages: rows.length,
    skipped,
    model: LOCAL_INDEX_ID,
    reuse: false,
    costUsd: 0,
  };
  const token = digest(JSON.stringify([preview, rows]));
  if (!confirm) return { ...preview, confirm: token };
  if (confirm !== token || !rows.length) throw Error('Stale or empty rebuild');
  const vectors = await embedLocal(
    rows.map((r) => r.body),
    'document',
  );
  populate(file, {
    research: empty,
    model: LOCAL_INDEX_ID,
    rows: rows.map((r, i) => ({ ...r, embedding: vectors[i] })),
  });
  return { ...preview, confirm: 'completed' };
}
if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw Error('import-legacy.ts export.json [preview digest]');
  console.log(
    JSON.stringify(
      await importLegacy(JSON.parse(readFileSync(path, 'utf8')), process.argv[3]),
      null,
      2,
    ),
  );
}
