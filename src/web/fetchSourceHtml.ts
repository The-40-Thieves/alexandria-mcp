import { fetchText } from '../utils/http.ts';
import { extractSource } from './extract.ts';
import { EXTRACTION_LIMITS } from './htmlLimits.ts';
import type { SourceRequest } from './sourceHtml.ts';

// Adapters fetching whole documents use the same cap while streaming and
// again after decoding. JSON wrappers and mixed text/HTML use extractSource directly.
export async function fetchSourceHtml<T extends SourceRequest>(url: string, request: T) {
  const body = await fetchText(url, { maxBytes: EXTRACTION_LIMITS.bytes });
  return extractSource(body, request);
}
