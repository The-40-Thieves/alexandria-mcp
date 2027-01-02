import type { LibraryResult } from '../types.ts';
import { fetchSourceHtml } from '../web/fetchSourceHtml.ts';

export { extractStandardEbooksText, normalizeStandardEbooksSearch } from '../web/sourceHtml.ts';

import { register, truncateText } from './registry.ts';

// Standard Ebooks' OPDS catalog feed used by the old adapter is no longer a
// practical way to search (it lists the whole catalog with no query
// support). The website's own /ebooks?query= search page is now the
// search surface; scrape its result <li> entries directly.
const BASE = 'https://standardebooks.org';

export async function standardEbooksSearch(query: string, limit: number): Promise<LibraryResult[]> {
  const params = new URLSearchParams({ query });
  return fetchSourceHtml(`${BASE}/ebooks?${params.toString()}`, { op: 'catalog', limit });
}

export async function standardEbooksRead(bookId: string): Promise<{
  text: string;
  title: string;
  authors: string[];
  language?: string;
}> {
  const { text, title } = await fetchSourceHtml(`${BASE}/ebooks/${bookId}/text/single-page`, {
    op: 'ebook',
    bookId,
  });

  if (text.length < 500) {
    throw new Error(
      `Standard Ebooks "${bookId}" returned unexpectedly short text (${text.length} chars). ` +
        `Check https://standardebooks.org/ebooks/${bookId} for the correct ID.`,
    );
  }

  return { text, title, authors: [], language: 'en' };
}

register('standardebooks', {
  description: 'Standard Ebooks — carefully typeset and proofread public domain ebooks.',
  supportsIngest: true,
  kind: 'scrape',
  cluster: 'literature',
  freshness: 'static',
  homepage: 'https://standardebooks.org',
  verifiedAt: '2026-09-01',
  search: standardEbooksSearch,
  async read(id) {
    const raw = await standardEbooksRead(id);
    return { ...raw, ...truncateText(raw.text) };
  },
});
