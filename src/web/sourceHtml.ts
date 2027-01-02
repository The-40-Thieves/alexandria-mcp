// Only parsed values cross the worker boundary. Selectors stay fixed here.
import { parse } from 'node-html-parser';
import type { LibraryResult } from '../types.ts';
import { normaliseWhitespace, stripHtml } from '../utils/text-clean.ts';
import { checkHtmlBytes, checkHtmlTree } from './htmlLimits.ts';

function checkedRoot(html: string) {
  checkHtmlBytes(html);
  const root = parse(html);
  checkHtmlTree(root);
  return root;
}

export interface WikicurrentSection {
  date: string;
  text: string;
}
function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function parseSections(html: string): WikicurrentSection[] {
  const root = checkedRoot(html);
  const sections: WikicurrentSection[] = [];
  for (const el of root.querySelectorAll('.current-events-main')) {
    const date = el.querySelector('.bday')?.text?.trim();
    const content = el.querySelector('.current-events-content')?.text;
    if (!date || !content) continue;
    sections.push({ date, text: collapseWhitespace(content) });
  }
  return sections;
}

// Standard Ebooks' OPDS catalog feed used by the old adapter is no longer a
// practical way to search (it lists the whole catalog with no query
// support). The website's own /ebooks?query= search page is now the
// search surface; scrape its result <li> entries directly.
const BASE = 'https://standardebooks.org';
function firstLink(group: ReturnType<typeof parse>, selector: 'p' | 'p.author') {
  for (const paragraph of group.querySelectorAll(selector)) {
    const link = paragraph.querySelector('a');
    if (link) return link;
  }
}
export function normalizeStandardEbooksSearch(html: string, limit: number): LibraryResult[] {
  const root = checkedRoot(html);
  // The page has other <li>s outside the results list (nav menus etc.), so
  // filter to entries that actually look like a book (typeof="schema:Book")
  // before slicing to `limit`; slicing first can leave a well-populated
  // results list under-represented if unrelated <li>s sort earlier in the DOM.
  const items = root
    .querySelectorAll('li')
    .filter((li) => li.getAttribute('typeof') === 'schema:Book');

  return items
    .flatMap((li) => {
      const titleLink = firstLink(li, 'p');
      const href = titleLink?.getAttribute('href') ?? '';
      const title = titleLink?.text?.trim() ?? '';
      if (!href || !title) return [];

      const bookId = href.replace(/^\/?ebooks\//, '').replace(/\/$/, '');
      const authorLink = firstLink(li, 'p.author');
      const author = authorLink?.text?.trim();

      return [
        {
          id: bookId,
          source: 'standardebooks' as const,
          title,
          authors: author ? [author] : [],
          hasFullText: true,
          previewUrl: `${BASE}/ebooks/${bookId}`,
        },
      ];
    })
    .slice(0, limit);
}
export function extractStandardEbooksText(
  html: string,
  bookId: string,
): { text: string; title: string } {
  const root = checkedRoot(html);
  const title = root.querySelector('title')?.text?.trim() ?? bookId;

  // The single-page view puts all compiled CSS in one <style><![CDATA[...]]>
  // block in <head>; node-html-parser's element-removal doesn't reliably
  // drop CDATA-wrapped content in this XHTML doc, so strip <script>/<style>
  // by regex on the raw markup before extracting body text.
  const withoutStyleScript = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  const bodyMatch = /<body[^>]*>([\s\S]*)<\/body>/i.exec(withoutStyleScript);
  const text = normaliseWhitespace(stripHtml(bodyMatch?.[1] ?? withoutStyleScript));
  return { text, title };
}

function runeberg(html: string) {
  const title = checkedRoot(html).querySelector('title')?.text;
  const scene = html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)<hr\b/i);
  const heading = scene && stripHtml(scene[1]).replace(/\s+/g, ' ').trim();
  const text =
    scene && normaliseWhitespace(stripHtml(scene[2].replace(/<(?:dt|dd|br|p)\b[^>]*>/gi, '\n')));
  return { title, heading, text };
}

export interface SourceOutputs {
  catalog: LibraryResult[];
  ebook: { title: string; text: string };
  news: WikicurrentSection[];
  runeberg: ReturnType<typeof runeberg>;
  classics: string | undefined;
  ccel: string;
  marxists: string;
  cervantes: string;
}

export type SourceRequest =
  | { op: 'catalog'; limit: number }
  | { op: 'ebook'; bookId: string }
  | { op: Exclude<keyof SourceOutputs, 'catalog' | 'ebook'> };
export function parseSource(
  html: string,
  request: SourceRequest,
): SourceOutputs[keyof SourceOutputs] {
  switch (request.op) {
    case 'catalog':
      return normalizeStandardEbooksSearch(html, request.limit);
    case 'ebook':
      return extractStandardEbooksText(html, request.bookId);
    case 'news':
      return parseSections(html);
    case 'runeberg':
      return runeberg(html);
  }
  const root = checkedRoot(html);
  switch (request.op) {
    case 'classics':
      return root.querySelector('pre')?.text;
    case 'ccel': {
      for (const el of root.querySelectorAll('script, style, nav, .nav, .header, .footer'))
        el.remove();
      return root.querySelector('body')?.text ?? html;
    }
    case 'marxists': {
      for (const el of root.querySelectorAll('script, style, .navigation, .updat, .footer, table'))
        el.remove();
      const body = root.querySelector('body');
      return normaliseWhitespace(body?.text ?? '');
    }
    case 'cervantes': {
      for (const el of root.querySelectorAll(
        'script, style, nav, header, footer, .nav, .header, .footer, .sidebar',
      )) {
        el.remove();
      }

      const content =
        root.querySelector('.texto, .text-content, article, main, #content') ??
        root.querySelector('body');
      return normaliseWhitespace(content?.text ?? stripHtml(html));
    }
  }
}
