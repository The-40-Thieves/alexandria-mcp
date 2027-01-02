// Match unpdf's per-page item and line-break semantics. Keep empty pages
// so library_read can reconstruct offsets from the same separator.
import { getDocumentProxy, getMeta } from 'unpdf';

export interface PdfPage {
  page: number;
  text: string;
}

export interface ExtractedPdf {
  truncated?: boolean;
  title?: string;
  pages: PdfPage[];
  text: string;
}

/** Test-only: pdf.test.ts asserts these stay equal to registry.ts's READ_MAX_CHARS. */
export const PDF_LIMITS_FOR_TESTS = { maxPages: 500, maxTextChars: 200_000 };

// The separator joining page texts into `text` - callers that need to map
// a char offset in `text` back to a page (the library_read handler) must
// use this same separator's length, not guess at one.
export const PDF_PAGE_JOINER = '\n\n';

type TextPage = { getTextContent(): Promise<{ items: readonly unknown[] }>; cleanup(): unknown };
type PageReader = { numPages: number; getPage(n: number): Promise<TextPage> };

// Keep text and page offsets aligned, even at the exact character limit.
// PDF.js still parses one page at a time inside the timed worker.
export async function readPdfPages(pdf: PageReader, limits = PDF_LIMITS_FOR_TESTS) {
  const pages: PdfPage[] = [];
  let chars = 0;
  let clipped = false;
  for (let n = 1; n <= Math.min(pdf.numPages, limits.maxPages); n++) {
    if (n > 1) {
      if (chars + PDF_PAGE_JOINER.length > limits.maxTextChars) break;
      chars += PDF_PAGE_JOINER.length;
    }
    const page = await pdf.getPage(n);
    try {
      const { items } = await page.getTextContent();
      const parts: string[] = [];
      for (const item of items) {
        if (!item || typeof item !== 'object' || !('str' in item) || typeof item.str !== 'string')
          continue;
        parts.push(item.str);
        if ('hasEOL' in item && item.hasEOL) parts.push('\n');
      }
      const raw = parts.join('').trim();
      let end = limits.maxTextChars - chars;
      clipped = raw.length > end;
      // Do not leave a dangling UTF-16 high surrogate at the cut.
      if (
        clipped &&
        end > 0 &&
        raw.charCodeAt(end - 1) >= 0xd800 &&
        raw.charCodeAt(end - 1) <= 0xdbff
      )
        end--;
      const text = raw.slice(0, end);
      pages.push({ page: n, text });
      chars += text.length;
      if (clipped || chars >= limits.maxTextChars) break;
    } finally {
      page.cleanup();
    }
  }
  return { pages, truncated: clipped || pages.length < pdf.numPages };
}

export async function extractPdf(bytes: Uint8Array, url: string): Promise<ExtractedPdf> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const { pages, truncated } = await readPdfPages(pdf);
    const text = pages.map((p) => p.text).join(PDF_PAGE_JOINER);

    if (!text.trim()) {
      throw new Error(`extractPdf: no extractable text in PDF at ${url}`);
    }

    // Metadata is best-effort: a PDF with a malformed /Info dict or none at
    // all still has its text, so a getMeta() failure never fails the whole
    // extraction.
    let title: string | undefined;
    try {
      const meta = await getMeta(pdf);
      const rawTitle = meta.info?.Title;
      if (typeof rawTitle === 'string' && rawTitle.trim()) title = rawTitle.trim();
    } catch {
      // no metadata available; extraction already succeeded above
    }

    return { title, pages, text, ...(truncated ? { truncated: true } : {}) };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
