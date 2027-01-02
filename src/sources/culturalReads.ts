import { fetchJSON, fetchText } from '../utils/http.ts';
import { register, truncateText } from './registry.ts';

type Loc = {
  item?: { rights_advisory?: string; title?: string };
  resources?: { files?: { url?: string; mimetype?: string }[][] }[];
};
// LOC Text Services returns page OCR keyed by the exact ALTO segment. Restrict
// direct page reads to historic US NDNP batches, well before the collection's
// 95-year threshold. A page never grants whole-volume or ingestion rights.
async function newspaperPage(segment: string, expectedIssue?: string) {
  const m =
    /^\/service\/ndnp\/[a-z0-9]+\/batch_[a-z0-9_]+\/data\/(sn\d{8})\/\d+\/((?:17|18|19)\d{2})(\d{2})(\d{2})(\d{2})\/\d+\.xml$/.exec(
      segment,
    );
  if (!m || Number(m[2]) > 1929 || Number(m[5]) < 1) return;
  const date = [m[2], m[3], m[4]].join('-');
  const stamp = Date.parse(date);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) return;
  const issue = m[1] + '/' + date + '/ed-' + Number(m[5]);
  if (expectedIssue && expectedIssue !== issue) return;
  const endpoint =
    'https://tile.loc.gov/text-services/word-coordinates-service?segment=' +
    segment +
    '&format=alto_xml&full_text=1';
  const response = await fetchJSON<Record<string, { full_text?: string }>>(
    endpoint,
    { maxBytes: 2_000_000 },
    25000,
    0,
  );
  const raw = Object.getOwnPropertyDescriptor(response, segment)?.value?.full_text;
  if (typeof raw !== 'string' || !raw.trim()) return;
  return {
    title: 'Chronicling America · ' + issue,
    authors: [],
    year: Number(m[2]),
    externalUrl: 'https://www.loc.gov/item/' + issue + '/',
    note: 'Library of Congress · one historical newspaper page (OCR) · ' + segment,
    ...truncateText(raw.trim()),
  };
}

export async function locText(id: string) {
  if (id.startsWith('/service/ndnp/')) return newspaperPage(id);
  const locator = id.replace(/^https?:\/\/www\.loc\.gov\/(?:item|resource)\//, '');
  const issue =
    /^(sn\d{8}\/((?:17|18|19)\d{2})-\d{2}-\d{2}\/ed-\d+)\/?(?:\?sp=([1-9]\d{0,3})|)$/.exec(locator);
  if (issue) {
    if (Number(issue[2]) > 1929) return;
    const resource =
      'https://www.loc.gov/resource/' +
      issue[1] +
      '/?fo=json' +
      (issue[3] ? '&sp=' + issue[3] : '');
    const data = await fetchJSON<{
      item?: { rights?: string[]; title?: string };
      resource?: { fulltext_file?: string };
    }>(resource, {}, 40000, 0);
    if (
      !data.item?.rights?.some((r) =>
        r.includes(
          'newspapers in Chronicling America are in the public domain or have no known copyright restrictions',
        ),
      )
    )
      return;
    const file = data.resource?.fulltext_file;
    if (!file) return;
    const link = new URL(file);
    if (
      link.origin !== 'https://tile.loc.gov' ||
      link.pathname !== '/text-services/word-coordinates-service' ||
      link.searchParams.get('format') !== 'alto_xml'
    )
      return;
    const page = await newspaperPage(link.searchParams.get('segment') ?? '', issue[1]);
    if (!page) return;
    return {
      ...page,
      title: data.item.title ?? page.title,
      externalUrl: page.externalUrl + (issue[3] ? '?sp=' + issue[3] : ''),
      truncated: issue[3] ? page.truncated : true,
    };
  }
  const match = /^(?:https:\/\/www.loc.gov\/item\/)?([\w-]+)\/?$/.exec(id);
  if (!match) return;
  const url = 'https://www.loc.gov/item/' + match[1] + '/';
  const r = await fetchJSON<Loc>(url + '?fo=json');
  const rights = r.item?.rights_advisory;
  if (
    typeof rights !== 'string' ||
    !/^(?:public domain|no known restrictions on publication)\.?$/i.test(rights.trim())
  )
    return;
  const urls = [
    ...new Set(
      (r.resources ?? [])
        .flatMap((x) => x.files?.flat() ?? [])
        .filter(
          (f) =>
            f.mimetype === 'text/plain' &&
            f.url &&
            /^https:\/\/(?:tile|www|chroniclingamerica)\.loc\.gov\//i.test(f.url),
        )
        .map((f) => String(f.url)),
    ),
  ];
  if (!urls.length) return;
  const parts = [];
  for (const u of urls.slice(0, 3)) parts.push(await fetchText(u, { maxBytes: 500000 }));
  const text = parts.join('\n\n').trim();
  if (text)
    return {
      title: r.item?.title ?? id,
      authors: [],
      externalUrl: url,
      note: rights + ' · Library of Congress · ' + parts.length + ' text resources',
      ...truncateText(text),
      ...(urls.length > 3 ? { truncated: true } : {}),
    };
}
type License = string | { id?: string };
type IIIF = {
  rights?: License;
  items?: {
    annotations?: { id?: string }[];
    body?: { id?: string; value?: string; type?: string };
  }[];
};
function publicLicense(rights?: License) {
  const value = typeof rights === 'string' ? rights : rights?.id;
  return typeof value === 'string' &&
    /^https?:\/\/creativecommons.org\/publicdomain\/(?:mark|zero)\/1\.0\/?$/.test(value)
    ? value
    : undefined;
}
export async function europeanaText(id: string, key: string) {
  if (!key || !/^\/[\w-]+\/[\w-]+$/.test(id)) return;
  const base = 'https://iiif.europeana.eu/presentation' + id;
  const get = (path: string) =>
    fetchJSON<IIIF>(base + path, {
      headers: {
        'X-Api-Key': key,
        Accept: 'application/ld+json;profile="http://iiif.io/api/presentation/3/context.json"',
      },
    });
  const manifest = await get('/manifest');
  const rights = publicLicense(manifest.rights);
  if (!rights) return;
  const pages = manifest.items?.flatMap((c) => c.annotations ?? []) ?? [];
  const parts: string[] = [];
  let partial = pages.length > 3;
  for (const p of pages.slice(0, 3)) {
    const suffix = p.id?.startsWith(base + '/annopage/') ? p.id.slice(base.length) : '';
    const match = /^\/annopage\/([\w-]+)(\?lang=[a-z]{2}|)$/.exec(suffix);
    if (!match) {
      partial = true;
      continue;
    }
    const annotations = await get(suffix);
    if (annotations.rights !== undefined && !publicLicense(annotations.rights)) {
      partial = true;
      continue;
    }
    // A page can contain a whole transcript and dozens of character selectors.
    // Construct the documented record URL and never follow arbitrary annotation links.
    const resource = 'https://api.europeana.eu/fulltext' + id + '/' + match[1];
    const items = annotations.items ?? [];
    const before = parts.length;
    if (items.some((item) => item.body?.id === resource)) {
      const doc = await fetchJSON<{
        id?: string;
        type?: string;
        edmRights?: License;
        value?: string;
      }>(resource + match[2], {
        headers: { 'X-Api-Key': key, Accept: 'application/ld+json' },
        maxBytes: 500000,
      });
      if (
        doc.id === resource &&
        doc.type === 'FullTextResource' &&
        publicLicense(doc.edmRights) &&
        typeof doc.value === 'string' &&
        doc.value.trim()
      )
        parts.push(doc.value);
    } else {
      for (const item of items)
        if (
          item.body?.type === 'TextualBody' &&
          typeof item.body.value === 'string' &&
          item.body.value.trim()
        )
          parts.push(item.body.value);
    }
    if (parts.length === before) partial = true;
  }
  if (parts.length)
    return {
      title: id,
      authors: [],
      externalUrl: 'https://www.europeana.eu/item' + id,
      note: 'Europeana IIIF · ' + rights,
      ...truncateText(parts.join('\n')),
      ...(partial ? { truncated: true } : {}),
    };
}
const catalog = 'https://catalog.hathitrust.org/api/volumes/full/';
async function volumes(q: string) {
  const match = /^(isbn|oclc|lccn):([0-9Xx-]{5,20})$/i.exec(q);
  if (!match) throw Error('Use isbn:, oclc: or lccn: followed by an identifier');
  const data = await fetchJSON<{
    items?: {
      htid: string;
      fromRecord?: string;
      rightsCode?: string;
      usRightsString?: string;
    }[];
    records?: Record<string, { titles?: string[] }>;
  }>(catalog + match[1].toLowerCase() + '/' + match[2] + '.json');
  return (data.items ?? []).map((item) => ({
    source: 'hathitrust',
    id: q + '#' + item.htid,
    title: (item.fromRecord && data.records?.[item.fromRecord]?.titles?.[0]) || item.htid,
    authors: [],
    hasFullText: false,
    previewUrl: 'https://babel.hathitrust.org/cgi/pt?id=' + encodeURIComponent(item.htid),
    description:
      'HathiTrust rights code ' +
      (item.rightsCode || 'unknown') +
      ' · US reader access: ' +
      (item.usRightsString || 'unknown'),
  }));
}
register('hathitrust', {
  description:
    'HathiTrust bibliographic metadata by ISBN, OCLC or LCCN. Volume rights and reader links only.',
  kind: 'rest',
  cluster: 'archives',
  freshness: 'daily',
  hidden: true,
  homepage: 'https://www.hathitrust.org',
  ingestPolicy: 'forbidden',
  supportsIngest: false,
  async search(q, n) {
    return (await volumes(q)).slice(0, n);
  },
  async read(id) {
    const v = (await volumes(id.split('#')[0])).find((r) => r.id === id);
    if (!v) throw Error('Volume not found');
    return {
      title: v.title,
      authors: [],
      metadataOnly: true,
      externalUrl: v.previewUrl,
      note: v.description + '. Use the authorized reader for eligible volumes.',
    };
  },
});
