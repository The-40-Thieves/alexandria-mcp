import { fetchText } from '../utils/http.ts';
import { applyAuth, requireAuthValue } from './kinds/rest.ts';
import type { AuthSpec } from './registry.ts';

const us = 'https://api.uspto.gov/api/v1/patent/applications';
const ops = 'https://ops.epo.org/3.2/rest-services/published-data';

const grants = {
  uspto: { type: 'header', env: 'USPTO_API_KEY', header: 'X-API-KEY' },
  epo: { type: 'bearer', env: 'EPO_OPS_TOKEN' },
} as const satisfies Record<string, AuthSpec>;
type PatentSource = keyof typeof grants;

export function patentAuth(source: PatentSource): AuthSpec {
  return { ...grants[source] };
}

// Local launcher scope. Adapters pass a source and operation, never a destination,
// credential or headers. Look up the current grant only at dispatch.
export async function fetchPatentMetadata(
  source: PatentSource,
  operation: 'search' | 'read',
  q: string,
  limit: number,
): Promise<string> {
  const read = operation === 'read';
  if (read && !(source === 'epo' ? /^[A-Z]{2}\d+[A-Z]?\d?$/ : /^\d{6,12}$/).test(q))
    throw Error('Invalid patent identifier');
  const size = Number.isFinite(limit) ? Math.max(1, Math.min(25, Math.floor(limit))) : 1;
  const endpoint =
    source === 'uspto'
      ? us + (read ? '/' + q : '/search')
      : ops +
        (read
          ? '/publication/epodoc/' + q + '/biblio'
          : '/search/biblio?q=' + encodeURIComponent('ti="' + q.replace(/"/g, ' ') + '"'));
  const auth = patentAuth(source);
  const value = requireAuthValue(source, auth);
  if (!value) throw Error('Missing patent credential');
  const { headers } = applyAuth(endpoint, {}, auth, value);
  try {
    const body = await fetchText(endpoint, {
      redirect: 'error',
      ...(source === 'uspto' && !read
        ? {
            method: 'POST',
            body: JSON.stringify({ q, pagination: { offset: 0, limit: size } }),
          }
        : {}),
      headers:
        source === 'uspto'
          ? { ...headers, Accept: 'application/json', 'Content-Type': 'application/json' }
          : { ...headers, Accept: 'application/xml', ...(read ? {} : { Range: '1-' + size }) },
    });
    if (body.includes(value)) throw Error('Patent response contained credential material');
    return body;
  } catch (error) {
    if (error instanceof Error && !error.message.includes(value)) throw error;
    throw Error('Patent request failed');
  }
}
