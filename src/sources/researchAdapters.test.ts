import assert from 'node:assert/strict';
import test from 'node:test';
import { getAdapter } from './registry.ts';
import { observation as readObservation } from './sdmxObservation.ts';
import './patentsStats.ts';
import { europeanaText, locText } from './culturalReads.ts';

void test('versioned dataflows and patent records keep stable keys, titles and policy', async (t) => {
  const before = { ...process.env };
  t.after(() => {
    process.env = before;
  });
  process.env.USPTO_API_KEY = 'fixture';
  process.env.EPO_OPS_TOKEN = 'fixture';
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    const u = String(input);
    const headers = new Headers(options.headers);
    if (u.includes('uspto.gov')) {
      assert.equal(headers.get('X-API-KEY'), 'fixture');
      return Response.json({
        patentFileWrapperDataBag: [
          {
            applicationNumberText: '17777777',
            applicationMetaData: { inventionTitle: 'Wind motor' },
          },
        ],
      });
    }
    if (u.includes('epo.org')) {
      assert.equal(headers.get('authorization'), 'Bearer fixture');
      return new Response(
        '<ops:world-patent-data><exchange-documents><exchange-document country="EP" doc-number="777777" kind="A1" family-id="99"><bibliographic-data><invention-title lang="en">Wind motor</invention-title></bibliographic-data></exchange-document></exchange-documents></ops:world-patent-data>',
      );
    }
    assert.equal(headers.get('authorization'), null);
    if (u.includes('imf.org'))
      return Response.json({
        data: {
          dataflows: [{ id: 'EXP', name: 'Export values', version: '2.0.0', agencyID: 'IMF' }],
        },
      });
    return new Response(
      '<message:Structure><message:Structures><structure:Dataflows><structure:Dataflow id="EXP" agencyID="OECD" version="1.0"><common:Name xml:lang="en">Export values</common:Name></structure:Dataflow></structure:Dataflows></message:Structures></message:Structure>',
    );
  });
  for (const [name, q] of [
    ['epo', 'Wind'],
    ['uspto', 'Wind'],
    ['imf', 'Export'],
    ['oecd', 'Export'],
  ]) {
    const a = getAdapter(name);
    assert.equal(a.ingestPolicy, 'forbidden');
    const [row] = await a.search(q, 2);
    const read = await a.read(row.id);
    assert.equal(read.title, row.title);
    assert.equal(read.metadataOnly, true);
  }
});
void test('restricted manifests do not trigger text retrieval', async (t) => {
  let allow = false;
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const u = String(input);
    if (u.endsWith('/manifest'))
      return Response.json({
        rights: allow ? 'https://creativecommons.org/publicdomain/mark/1.0/' : 'restricted',
        items: [{ annotations: [{ id: 'https://iiif.europeana.eu/presentation/1/a/annopage/b' }] }],
      });
    if (u.endsWith('json'))
      return Response.json({
        item: { title: 'Record', rights_advisory: allow ? 'Public domain' : 'Restricted' },
        resources: [
          { files: [[{ mimetype: 'text/plain', url: 'https://tile.loc.gov/sample.txt' }]] },
        ],
      });
    reads++;
    return u.endsWith('txt')
      ? new Response('Letter')
      : Response.json({ items: [{ body: { type: 'TextualBody', value: 'Transcript' } }] });
  });
  assert.equal(await locText('123'), undefined);
  assert.equal(await europeanaText('/1/a', 'fixture'), undefined);
  assert.equal(reads, 0);
  allow = true;
  assert.equal((await locText('123'))?.text, 'Letter');
  assert.equal((await europeanaText('/1/a', 'fixture'))?.text, 'Transcript');
});

void test('exact annual SDMX reads validate every dimension, version, year, units and source vintage', async (t) => {
  const key = 'obs:IMF.RES/WEO/9.0.0/USA.NGDP_RPCH.A/2022';
  const h =
    'STRUCTURE_ID,COUNTRY,INDICATOR,FREQUENCY,TIME_PERIOD,OBS_VALUE,UNIT,COUNTRY_UPDATE_DATE,COMMENT';
  const row = 'IMF.RES:WEO(9.0.0),USA,NGDP_RPCH,A,2022,2.45,PT,2025-09-21,"note, ""quoted"""';
  let body = h + '\n' + row.replace('2022', '2021') + '\n' + row;
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    count++;
    assert.equal(new Headers(options.headers).get('authorization'), null);
    return String(input).includes('oecd.org')
      ? new Response(
          'DATAFLOW,REF_AREA,FREQ,METHODOLOGY,MEASURE,UNIT_MEASURE,EXPENDITURE,ADJUSTMENT,TRANSFORMATION,TIME_PERIOD,OBS_VALUE\nOECD.SDD.TPS:DSD_PRICES@DF_PRICES_ALL(1.0),USA,A,N,CPI,PA,_T,N,GY,2022,8.01',
        )
      : new Response(body);
  });
  const imf = getAdapter('imf');
  const data = await imf.read(key);
  assert.equal(data.metadataOnly, true);
  const observation = JSON.parse(data.note ?? '{}');
  assert.equal(observation.value, '2.45');
  assert.equal(observation.sourceUpdated, '2025-09-21');
  assert.equal(observation.dimensions.INDICATOR, 'NGDP_RPCH');
  for (const bad of [
    key.replace('.A/', '.M/'),
    key + '/',
    key.replace('USA', '*'),
    key.replace('9.0.0', 'latest'),
    key.replace('2022', '2022?all'),
  ])
    await assert.rejects(imf.read(bad));
  assert.equal(count, 1);
  for (const failure of [
    row + '\n' + row,
    row.replace('USA', 'GBR'),
    row.replace('9.0.0', '8.0.0'),
    row.replace('2022', '2021'),
    row.replace('PT', ''),
    row.replace('2.45', 'NaN'),
  ]) {
    body = h + '\n' + failure;
    // Exercise each malformed response below the registry's warm read cache.
    await assert.rejects(readObservation('imf', key));
  }
  const o = await getAdapter('oecd').read(
    'obs:OECD.SDD.TPS/DSD_PRICES@DF_PRICES_ALL/1.0/USA.A.N.CPI.PA._T.N.GY/2022',
  );
  assert.equal(JSON.parse(o.note ?? '{}').unit, 'PA');
  assert.equal(JSON.parse(o.note ?? '{}').sourceUpdated, null);
});
void test('patent adapters reject missing credentials before transport and never follow a redirect', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return new Response(null, { status: 302, headers: { location: 'https://example.org/test' } });
  });
  for (const [source, key] of [
    ['uspto', 'USPTO_API_KEY'],
    ['epo', 'EPO_OPS_TOKEN'],
  ]) {
    const calls = requests;
    if (source === 'uspto') delete process.env.USPTO_API_KEY;
    else delete process.env.EPO_OPS_TOKEN;
    await assert.rejects(
      getAdapter(source).search('solar', 1),
      (err: unknown) => err instanceof Error && err.message.includes(key),
    );
    assert.equal(requests, calls);
    if (source === 'uspto') process.env.USPTO_API_KEY = 'fixture';
    else process.env.EPO_OPS_TOKEN = 'fixture';
    await assert.rejects(getAdapter(source).search('solar', 1), /Redirect refused/);
    assert.equal(requests, calls + 1);
  }
});

void test('local patent credentials are resolved per operation and withheld from results', async (t) => {
  const before = { ...process.env };
  t.after(() => {
    process.env = before;
  });
  const adapter = getAdapter('uspto');
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(String(input), 'https://api.uspto.gov/api/v1/patent/applications/search');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), null);
    const current = headers.get('x-api-key') ?? '';
    seen.push(current);
    return Response.json({ patentFileWrapperDataBag: [], echoed: current });
  });
  for (const value of ['test-first-grant', 'test-second-grant']) {
    process.env.USPTO_API_KEY = value;
    await assert.rejects(adapter.search('wind', 1), /response contained credential material/);
  }
  delete process.env.USPTO_API_KEY;
  await assert.rejects(adapter.search('wind', 1), /requires USPTO_API_KEY/);
  assert.deepEqual(seen, ['test-first-grant', 'test-second-grant']);
});
