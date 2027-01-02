// A matched work and a verified citation are different outcomes.
const ids = ['1706.03762', '2005.14165', '1512.03385', '2006.11239', '2010.11929', '1406.2661'];
const normal = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
export function controls(titles) {
  if (titles.length !== 6 || new Set(titles.map(normal)).size !== 6)
    throw Error('Expected the six fixed paper titles');
  const doi = (i) => '10.48550/arXiv.' + ids[i];
  return [
    ...titles.map((title, i) => ({ kind: 'doi', text: doi(i), title })),
    ...titles.map((title) => ({ kind: 'title', title, text: title })),
    ...titles.map((title, i) => ({
      kind: 'conflict',
      text: title + '. https://doi.org/' + doi((i + 1) % 6),
      title,
    })),
    ...titles.map((title) => ({
      kind: 'invented',
      title,
      text: title + ' for the Synthetic Birch Observatory, Journal of Imaginary Measurements 2099',
    })),
    { kind: 'invented', title: '', text: '10.0000/alexandria-nonexistent-00000000' },
  ];
}
export function score(rows, input) {
  if (!Array.isArray(rows) || rows.length !== input.length)
    throw Error('Incomplete reference response');
  return input.map(({ kind, title }, i) => {
    const r = rows[i];
    const hit = r.work?.title ?? r.title;
    const status = r.status ?? (typeof r.match === 'string' ? r.match : undefined);
    const flagged =
      r.identifiers?.some((x) => x.status === 'mismatch') ||
      r.differences?.includes('title') ||
      r.title_overlap === 0;
    const same = !!title && normal(hit) === normal(title);
    const candidate = !!hit || !!r.work_id || !!r.work?.id;
    return {
      kind,
      index: i,
      candidate,
      sameTitle: same,
      flagged: !!flagged,
      status: status ?? null,
      exactPositive: (kind === 'title' || kind === 'doi') && same,
    };
  });
}
export async function usage() {
  if (!process.env.OPENALEX_API_KEY) return null;
  try {
    const r = await fetch(
      'https://api.openalex.org/rate-limit?api_key=' +
        encodeURIComponent(process.env.OPENALEX_API_KEY),
      { redirect: 'error', signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) return null;
    const { rate_limit: l } = await r.json();
    return { used: l.daily_used_usd, left: l.daily_remaining_usd, reset: l.resets_at };
  } catch {
    return null;
  }
}
export function delta(a, b) {
  return a &&
    b &&
    a.reset === b.reset &&
    Number.isFinite(a.used) &&
    Number.isFinite(b.used) &&
    b.used >= a.used
    ? Number((b.used - a.used).toFixed(6))
    : null;
}
export async function restControls(titles) {
  const before = await usage();
  if (!(before?.left >= 0.05)) throw Error('No verified budget');
  const input = controls(titles);
  const start = performance.now();
  const r = await fetch(
    'https://api.openalex.org/references/check?api_key=' +
      encodeURIComponent(process.env.OPENALEX_API_KEY),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ references: input.map((x) => x.text) }),
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    },
  );
  if (!r.ok) throw Error('Reference API HTTP ' + r.status);
  const data = await r.json();
  return {
    label: 'REST references',
    ms: Math.round(performance.now() - start),
    cost: data.meta?.cost_usd ?? null,
    rows: score(data.results, input),
    budgetDelta: delta(before, await usage()),
  };
}
