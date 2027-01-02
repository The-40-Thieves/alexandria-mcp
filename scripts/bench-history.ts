// Explicit rerun only. Never use a manual check to populate a dated result.
import { digest } from '../src/tools/researchClaims.ts';
import { datedCapture, needsReview } from '../src/tools/researchObservation.ts';

const page = 'https://www.iana.org/help/example-domains';
const cutoff = '2026-12-15T00:00:00Z';
async function manual() {
  const response = await fetch(page, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('page unavailable');
  return digest(await response.text());
}
async function snapshot() {
  const key = process.env.EXA_API_KEY;
  if (!key) return;
  const response = await fetch('https://api.exa.ai/contents', {
    method: 'POST',
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ urls: [page], snapshotAsOf: cutoff, text: { maxCharacters: 500 } }),
    redirect: 'error',
    signal: AbortSignal.timeout(16000),
  });
  const data = (await response.json()) as { results?: { url: string; snapshotAt?: string }[] };
  const hit = response.ok ? data.results?.find((r) => r.url === page) : undefined;
  console.log({
    provider: 'exa',
    status: response.status,
    ...datedCapture(cutoff, new Date().toISOString(), hit?.snapshotAt),
  });
}
async function index(url: string) {
  const params = new URLSearchParams({
    url,
    output: 'json',
    matchType: 'exact',
    limit: '5',
    filter: 'status:200',
  });
  const response = await fetch(
    'https://index.commoncrawl.org/CC-MAIN-2026-51-index?' + params.toString(),
    {
      headers: { 'user-agent': 'Alexandria/12 limited research benchmark' },
      signal: AbortSignal.timeout(45000),
      redirect: 'error',
    },
  );
  const lines = response.ok ? (await response.text()).trim().split('\n').filter(Boolean) : [];
  const retrievedAt = new Date().toISOString();
  const matches = lines
    .slice(0, 5)
    .map((line) => JSON.parse(line))
    .filter((r) => r.url === url && String(r.status) === '200' && /^\d{14}$/.test(r.timestamp))
    .map((r) => ({
      ...datedCapture(
        cutoff,
        retrievedAt,
        r.timestamp.replace(/^(.{4})(..)(..)(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6Z'),
      ),
      digest: r.digest,
      offset: r.offset,
      filename: r.filename,
      length: r.length,
    }));
  console.log({
    provider: 'commoncrawl',
    url,
    cutoff,
    retrievedAt,
    status: response.status,
    matches,
  });
}
for (const task of [
  async () =>
    console.log({
      manualChange: needsReview({
        provider: 'manual',
        previous: await manual(),
        current: await manual(),
      }),
    }),
  snapshot,
  () => index('https://example.com/'),
  () => index(page),
]) {
  try {
    await task();
  } catch (e) {
    console.log(task.name || 'public probe', e instanceof Error ? e.name : 'unavailable');
  }
}
