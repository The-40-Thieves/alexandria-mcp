import { type CitationGrade, fetchOpenAlexGradeSignals, normalizeDoi } from './citationGrade.ts';
import { fetchJSON } from './http.ts';
export type Notice = {
  doi: string;
  provider: string;
  type: string;
  noticeId?: string;
  effective?: string;
};
export type Review = {
  doi: string;
  checked: string;
  status: 'retracted' | 'corrected' | 'unknown' | 'clear';
  notices: Notice[];
  preprint?: boolean;
  doaj?: boolean;
  peerReviewed?: boolean;
};
type Work = {
  DOI?: string;
  type?: string;
  'updated-by'?: {
    type: string;
    DOI?: string;
    source?: string;
    updated?: { 'date-parts'?: number[][] };
  }[];
};
export async function reviewDoi(
  id: string,
  oa?: { retracted?: boolean; doaj?: boolean; sourceType?: string },
  lookup = true,
): Promise<Review> {
  const doi = normalizeDoi(id);
  if (!/^10\.\d{4,9}\/[^\s]+$/.test(doi)) throw Error('Invalid DOI');
  const signals = oa ?? (lookup ? (await fetchOpenAlexGradeSignals([doi])).get(doi) : undefined);
  const notices = new Map<string, Notice>();
  if (signals?.retracted) notices.set('oa', { doi, type: 'retraction', provider: 'openalex' });
  let work: Work | undefined;
  try {
    const res = await fetchJSON<{ message: Work }>(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      {},
      5000,
      0,
    );
    if (normalizeDoi(res.message.DOI ?? '') !== doi) throw Error('Different DOI');
    for (const entry of res.message['updated-by'] ?? []) {
      const parts = entry.updated?.['date-parts']?.[0];
      const n: Notice = {
        doi,
        provider:
          entry.source === 'retraction-watch' ? 'crossref/retraction-watch' : 'crossref/publisher',
        type: entry.type.toLowerCase(),
        noticeId: entry.DOI,
        effective: parts?.map((v, i) => String(v).padStart(i ? 2 : 4, '0')).join('-'),
      };
      notices.set(JSON.stringify(n), n);
    }
    work = res.message;
  } catch {
    /* Missing provider data cannot clear an earlier concern. */
  }
  const list = [...notices.values()];
  const status = list.some((n) => /retract|withdraw/.test(n.type))
    ? 'retracted'
    : list.length
      ? 'corrected'
      : !work || signals?.retracted === undefined
        ? 'unknown'
        : 'clear';
  return {
    doi,
    checked: new Date().toISOString(),
    notices: list,
    status,
    preprint: work?.type === 'posted-content' || signals?.sourceType === 'preprint',
    doaj: signals?.doaj,
  };
}
export function trustScore(grade?: CitationGrade) {
  if (!grade) return 0;
  const r = grade.signals.review;
  if (grade.signals.retracted || r?.status === 'retracted') return -100;
  const age = grade.signals.year
    ? Math.max(0, new Date().getUTCFullYear() - grade.signals.year)
    : 20;
  return (
    { A: 40, B: 30, C: 20, D: 10 }[grade.tier] +
    Number(!!r?.peerReviewed) * 3 +
    Number(!!r?.doaj) * 2 -
    Number(!!r?.preprint) * 4 -
    Math.min(age, 20) / 10 -
    (r?.status === 'unknown' ? 5 : r?.status === 'corrected' ? 20 : 0)
  );
}
