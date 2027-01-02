import type { ReadResult } from '../types.ts';
import { fetchText } from '../utils/http.ts';

const profiles = {
  imf: {
    agency: 'IMF.RES',
    flow: 'WEO',
    dims: ['COUNTRY', 'INDICATOR', 'FREQUENCY'],
    unit: 'UNIT',
    freq: 'FREQUENCY',
  },
  oecd: {
    agency: 'OECD.SDD.TPS',
    flow: 'DSD_PRICES@DF_PRICES_ALL',
    dims: [
      'REF_AREA',
      'FREQ',
      'METHODOLOGY',
      'MEASURE',
      'UNIT_MEASURE',
      'EXPENDITURE',
      'ADJUSTMENT',
      'TRANSFORMATION',
    ],
    unit: 'UNIT_MEASURE',
    freq: 'FREQ',
  },
};
type Provider = keyof typeof profiles;
// A response is capped before parsing. Quoted fields may include commas, newlines and doubled quotes.
function csv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  for (let i = 0; i < body.length; i++) {
    const ch = body.charAt(i);
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (body[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ',' || ch === '\n') {
      row.push(cell);
      closed = false;
      cell = '';
      if (ch === '\n') {
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
      }
    } else if (closed) throw Error('Malformed SDMX field');
    else if (ch === '"' && !cell) quoted = true;
    else cell += ch;
  }
  if (quoted) throw Error('Unterminated SDMX field');
  return rows;
}
export async function observation(name: Provider, id: string): Promise<ReadResult> {
  const profile = profiles[name];
  const [agency, flow, version = '', key = '', period, ...extra] = id.slice(4).split('/');
  const codes = key.split('.');
  const parts = version.split('.');
  if (
    !id.startsWith('obs:') ||
    extra.length ||
    agency !== profile.agency ||
    flow !== profile.flow ||
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((part) => !/^\d+$/.test(part)) ||
    !/^\d{4}$/.test(period) ||
    codes.length !== profile.dims.length ||
    codes.some((c) => !/^[_A-Z0-9-]{1,48}$/.test(c)) ||
    codes[profile.dims.indexOf(profile.freq)] !== 'A'
  )
    throw Error('Use an exact annual WEO or OECD CPI series, version and year');
  const url =
    name === 'imf'
      ? 'https://api.imf.org/external/sdmx/3.0/data/dataflow/' +
        agency +
        '/' +
        flow +
        '/' +
        version +
        '/' +
        key
      : 'https://sdmx.oecd.org/public/rest/data/' +
        agency +
        ',' +
        encodeURIComponent(flow) +
        ',' +
        version +
        '/' +
        key +
        '?startPeriod=' +
        period +
        '&endPeriod=' +
        period +
        '&dimensionAtObservation=AllDimensions';
  const raw = await fetchText(
    url,
    { maxBytes: 262144, headers: { Accept: 'text/csv', 'Accept-Language': 'en' } },
    16000,
    0,
  );
  const rows = csv(raw);
  const header = rows.shift();
  if (
    !header ||
    new Set(header).size !== header.length ||
    ![...profile.dims, 'TIME_PERIOD', 'OBS_VALUE', profile.unit].every((k) => header.includes(k))
  )
    throw Error('Unexpected SDMX columns');
  const expected = agency + ':' + flow + '(' + version + ')';
  const found = rows.flatMap((cells) => {
    if (cells.length !== header.length) throw Error('SDMX row width mismatch');
    const row = new Map(header.map((k, i) => [k, cells.at(i) ?? '']));
    if (
      (row.get('STRUCTURE_ID') ?? row.get('DATAFLOW')) !== expected ||
      row.get('TIME_PERIOD') !== period ||
      !profile.dims.every((d, i) => row.get(d) === codes.at(i))
    )
      return [];
    return [row];
  });
  if (found.length !== 1) throw Error('Missing or ambiguous SDMX observation');
  const data = found[0];
  const value = data.get('OBS_VALUE');
  const unit = data.get(profile.unit);
  if (!unit || !value?.trim() || !Number.isFinite(Number(value)) || data.get('ACTION') === 'D')
    throw Error('Missing unit or unavailable observation');
  const metadata = {
    flow: expected,
    dimensions: Object.fromEntries(profile.dims.map((d) => [d, data.get(d)])),
    period,
    value,
    unit,
    frequency: data.get(profile.freq),
    scale: data.get('SCALE') || data.get('UNIT_MULT') || null,
    referencePeriod: data.get('REFERENCE_PERIOD') || data.get('BASE_PER') || null,
    status: data.get('OBS_STATUS') || data.get('STATUS') || null,
    sourceUpdated: data.get('COUNTRY_UPDATE_DATE') || data.get('LAST_UPDATE') || null,
    checked: new Date().toISOString(),
  };
  return {
    metadataOnly: true,
    externalUrl: url,
    title: flow + ' · ' + key + ' · ' + period,
    authors: [agency],
    note: JSON.stringify(metadata),
  };
}
