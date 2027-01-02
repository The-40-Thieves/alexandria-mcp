import { XMLParser } from 'fast-xml-parser';
import type { LibraryResult } from '../types.ts';
import { fetchText } from '../utils/http.ts';
import { fetchPatentMetadata, patentAuth } from './patentCredentials.ts';
import { register } from './registry.ts';
import { observation } from './sdmxObservation.ts';

const xml = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  processEntities: false,
  parseTagValue: false,
});
const asList = <T>(x: T | T[] | undefined): T[] =>
  x === undefined ? [] : Array.isArray(x) ? x : [x];
const roots = {
  oecd: 'https://sdmx.oecd.org/public/rest/dataflow',
  imf: 'https://api.imf.org/external/sdmx/3.0/structure/dataflow',
};
type Flow = { agencyID: string; id: string; version: string; name: string };
export function datasets(source: keyof typeof roots, body: string): LibraryResult[] {
  const flows: Flow[] =
    source === 'imf'
      ? JSON.parse(body).data.dataflows
      : asList(xml.parse(body).Structure?.Structures?.Dataflows?.Dataflow).map((f) => ({
          agencyID: f['@_agencyID'],
          id: f['@_id'],
          version: f['@_version'],
          name: asList(f.Name).map((n) => n['#text'] ?? n)[0],
        }));
  return flows
    .filter((f) => f.id && f.name && f.version && f.agencyID)
    .map((f) => {
      const id = [f.agencyID, f.id, f.version].join('/');
      return {
        source,
        id,
        title: String(f.name),
        authors: [f.agencyID],
        hasFullText: false,
        previewUrl: roots[source] + '/' + id,
      };
    });
}
for (const name of ['imf', 'oecd'] as const) {
  const root = roots[name];
  const get = async (id: string) =>
    datasets(
      name,
      await fetchText(root + '/' + id + '?detail=allstubs', {
        maxBytes: 4000000,
        headers: {
          Accept:
            name === 'imf'
              ? 'application/vnd.sdmx.structure+json;version=2.0.0'
              : 'application/xml',
        },
      }),
    );
  register(name, {
    kind: 'rest',
    cluster: 'economics',
    freshness: 'daily',
    description:
      name.toUpperCase() + ' versioned SDMX catalog and exact annual observation metadata.',
    homepage: root,
    hidden: true,
    supportsIngest: false,
    ingestPolicy: 'forbidden',
    async search(q, limit) {
      const words = q.toLowerCase().split(/\s+/);
      return (await get('all/all/latest'))
        .filter((f) => words.every((w) => (f.title + ' ' + f.id).toLowerCase().includes(w)))
        .slice(0, limit);
    },
    async read(id) {
      if (id.startsWith('obs:')) return observation(name, id);
      if (!/^[\w.-]+\/[\w.@-]+\/[\d.]+$/.test(id) || id.split('/').some((s) => /^\.+$/.test(s)))
        throw Error('Use the versioned dataflow ID from search');
      const flow = (await get(id)).find((r) => r.id === id);
      if (!flow) throw Error('Dataset version missing');
      return {
        title: flow.title,
        authors: flow.authors,
        metadataOnly: true,
        externalUrl: flow.previewUrl,
        note:
          'Dataset definition ' +
          id +
          '. Exact annual WEO or OECD CPI observations use obs:agency/flow/version/series/year.',
      };
    },
  });
}
type Application = {
  applicationNumberText: string;
  applicationMetaData?: {
    inventionTitle?: string;
    filingDate?: string;
    firstApplicantName?: string;
  };
};
export function usApplications(data: {
  patentFileWrapperDataBag?: Application[];
}): LibraryResult[] {
  return (data.patentFileWrapperDataBag ?? [])
    .filter((a) => a.applicationNumberText)
    .map((a) => {
      const m = a.applicationMetaData;
      return {
        source: 'uspto',
        id: a.applicationNumberText,
        title: m?.inventionTitle ?? a.applicationNumberText,
        authors: m?.firstApplicantName ? [m.firstApplicantName] : [],
        published: m?.filingDate,
        hasFullText: false,
      };
    });
}
export function publications(body: string): LibraryResult[] {
  const world = xml.parse(body)['world-patent-data'];
  const records =
    world?.['exchange-documents']?.['exchange-document'] ??
    world?.['biblio-search']?.['search-result']?.['exchange-documents'] ??
    [];
  return asList(records)
    .flatMap((r) => asList(r['exchange-document'] ?? r))
    .filter((r) => r['@_doc-number'] && r['@_country'])
    .map((r) => {
      const id = r['@_country'] + r['@_doc-number'] + (r['@_kind'] ?? '');
      const title = asList(r['bibliographic-data']?.['invention-title'])[0];
      return {
        source: 'epo',
        id,
        title: String(title?.['#text'] ?? title ?? id),
        authors: [],
        hasFullText: false,
        subjects: r['@_family-id'] ? [String(r['@_family-id'])] : [],
      };
    });
}
for (const name of ['uspto', 'epo'] as const) {
  const auth = patentAuth(name);
  const load = async (q: string, limit: number, read = false) => {
    const body = await fetchPatentMetadata(name, read ? 'read' : 'search', q, limit);
    return name === 'uspto' ? usApplications(JSON.parse(body)) : publications(body).slice(0, limit);
  };
  register(name, {
    description:
      name === 'uspto'
        ? 'USPTO Open Data Portal application records'
        : 'EPO Open Patent Services publication metadata',
    homepage: name === 'uspto' ? 'https://data.uspto.gov' : 'https://developers.epo.org',
    kind: 'rest',
    cluster: 'law',
    freshness: 'daily',
    hidden: true,
    auth,
    ingestPolicy: 'forbidden',
    supportsIngest: false,
    search: load,
    async read(id) {
      const item = (await load(id, 1, true)).find((r) => r.id === id);
      if (!item) throw Error('Publication unavailable');
      return {
        title: item.title,
        authors: item.authors,
        metadataOnly: true,
        note: [item.id, item.published, ...(item.subjects ?? [])].filter(Boolean).join(' · '),
      };
    },
  });
}
