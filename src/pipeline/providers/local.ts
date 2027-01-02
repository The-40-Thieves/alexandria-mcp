import { homedir } from 'node:os';
import path from 'node:path';
import { config } from '../../config.ts';
import type { EmbeddingProvider } from '../../types.ts';

const MODEL = 'nomic-embed-text-v1.5';
const REVISION = 'e9b6763023c676ca8431644204f50c2b100d9aab';
export const DIMENSIONS = 768;
export const LOCAL_INDEX_ID = `${MODEL}@${REVISION}:q8:${DIMENSIONS}:search-v1`;

export function localDirectory(): string {
  return path.resolve(config.ALEXANDRIA_LOCAL_DIR ?? path.join(homedir(), '.alexandria'));
}

export function corpusPath(): string {
  return path.join(localDirectory(), 'corpus.sqlite');
}

// The published runtime ships ESM without declarations. Check the resolved
// model against the index identity before allowing writes or queries.
async function loadLocal(root: string): Promise<EmbeddingProvider> {
  // @ts-expect-error The published package has no .d.ts entry point.
  const runtime = await import('@the-40-thieves/reliquary-tc-embedder-local');
  const info = runtime.modelInfoByName(MODEL);
  const provider: EmbeddingProvider = runtime.createEmbeddingProvider({
    model: MODEL,
    quantized: true,
    modelsRoot: path.join(root, 'models'),
  });
  if (info?.revision !== REVISION || provider.dimensions !== DIMENSIONS) {
    throw new Error(
      'Unexpected local model revision or dimensions. Check the installed embedder before reindexing.',
    );
  }
  return provider;
}

let runtime: { root: string; provider: Promise<EmbeddingProvider> } | undefined;

export async function embedLocal(
  texts: string[],
  input: 'document' | 'query',
): Promise<number[][]> {
  if (!texts.length) return [];
  const root = localDirectory();
  if (runtime?.root !== root) runtime = { root, provider: loadLocal(root) };
  const provider = await runtime.provider;
  const vectors: number[][] = [];
  // Bound ONNX working memory even for book-length input. Nomic requires
  // distinct prefixes for passages and queries in the same vector space.
  for (let i = 0; i < texts.length; i += 8) {
    const batch = texts.slice(i, i + 8).map((text) => `search_${input}: ${text}`);
    const rows = await provider.embed(batch);
    if (
      rows.length !== batch.length ||
      rows.some((v) => v.length !== DIMENSIONS || !v.every(Number.isFinite))
    ) {
      throw new Error('Invalid local embedding batch');
    }
    vectors.push(...rows);
  }
  return vectors;
}
