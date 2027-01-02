import { archivedRead } from '../src/web/archivedRead.ts';

for (const id of ['https://example.com/', 'https://www.iana.org/help/example-domains']) {
  const result = await archivedRead(id, '2026-12-15T00:00:00Z', 'CC-MAIN-2026-51');
  console.log(
    JSON.stringify({ id, ...result.archive, chars: 'text' in result ? result.text?.length : 0 }),
  );
}
