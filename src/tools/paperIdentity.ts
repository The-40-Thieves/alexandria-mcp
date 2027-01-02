import type { LibraryResult } from '../types.ts';

function normalize(input: string) {
  const v = input
    .trim()
    .toLowerCase()
    .replace(/^doi:https?:\/\/doi\.org\//, 'doi:')
    .replace(/^https?:\/\/doi\.org\//, 'doi:')
    .replace(/^(?:doi:)?10\.48550\/arxiv\./, 'arxiv:')
    .replace(/^pmid:https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/?$/, 'pmid:$1')
    .replace(
      /^pmcid:https?:\/\/(?:www\.ncbi\.nlm\.nih\.gov\/pmc|pmc\.ncbi\.nlm\.nih\.gov)\/articles\/(pmc\d+)\/?$/,
      'pmcid:$1',
    )
    .replace(/^openalex:https?:\/\/openalex\.org\//, 'openalex:');
  if (v.startsWith('arxiv:')) {
    const base = v.slice(6).replace(/v\d+$/, '');
    return /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})$/.test(base) ? v : undefined;
  }
  if (/^(?:doi:10\.\d{4,9}\/\S+|pmid:\d+|pmcid:pmc\d+|openalex:w\d+|firecrawl:\d+)$/.test(v))
    return v;
  return undefined;
}

function aliases(row: LibraryResult) {
  const ids = [...(row.identifiers ?? []), row.id, row.source + ':' + row.id];
  if (row.doi) ids.push('doi:' + row.doi);
  if (/^10\.\d{4,9}\//i.test(row.id)) ids.push('doi:' + row.id);
  const keys = new Set<string>();
  for (const id of ids) {
    const k = normalize(id);
    if (!k) continue;
    if (k.startsWith('arxiv:') && /v\d+$/.test(k)) {
      keys.add('version:' + k);
      keys.add(k.replace(/v\d+$/, ''));
    } else keys.add(k);
  }
  if (!keys.size) keys.add('local:' + row.source + ':' + row.id);
  return keys;
}

// Resolve the entire bounded batch before merging. An unversioned bridge
// between v1 and v2 cannot decide which one represents a third provider.
export function reconcile(rows: LibraryResult[]) {
  const groups: { ids: Set<string>; indices: number[] }[] = [];
  for (const [i, row] of rows.entries()) {
    const ids = aliases(row);
    const indices = [i];
    for (let n = groups.length - 1; n >= 0; n--) {
      const g = groups[n];
      if (![...ids].some((id) => g.ids.has(id))) continue;
      for (const id of g.ids) ids.add(id);
      indices.push(...g.indices);
      groups.splice(n, 1);
    }
    groups.push({ ids, indices });
  }
  const unique: number[] = [];
  const conflicts: { indices: number[]; fields: string[] }[] = [];
  for (const { ids, indices } of groups) {
    indices.sort((a, b) => a - b);
    const fields = [...ids].map((id) => id.split(':')[0]);
    const repeated = [...new Set(fields.filter((f, i) => fields.indexOf(f) !== i))];
    if (repeated.length) {
      conflicts.push({ indices, fields: repeated });
      unique.push(...indices);
    } else unique.push(indices[0]);
  }
  return { unique: unique.sort((a, b) => a - b), conflicts };
}
