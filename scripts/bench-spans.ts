// Read one local evidence_spans.py record on stdin. Report candidates only.
// No database writes. Offsets refer to the TEI paragraph, never to raw PDF bytes.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { admissibleQuote, digest, proposal, revise } from '../src/tools/researchClaims.ts';

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const item = z.object({
  quote: z.string().min(1).max(600),
  utf16: z.tuple([z.number().int().nonnegative(), z.number().int().positive()]),
  quoteHash: sha,
});
const record = z
  .object({
    pdfHash: sha,
    paragraph: z.object({
      text: z.string().min(1),
      textHash: sha,
      coords: z.string().min(1),
      index: z.number().int().nonnegative(),
      candidates: z.array(z.unknown()),
    }),
  })
  .parse(JSON.parse(readFileSync(0, 'utf8')));
const { paragraph: p, pdfHash } = record;
if (digest(p.text) !== p.textHash) throw Error('Paragraph differs from extraction');
const coords = p.coords.split(';').map((c) => c.split(',').map(Number));
if (
  coords.some(
    ([page, x, y, w, h], i) =>
      coords[i].length !== 5 ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      ![x, y, w, h].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0,
  )
)
  throw Error('Invalid paragraph coordinates');
const proposals = p.candidates.flatMap((c) => {
  const parsed = item.safeParse(c);
  if (!parsed.success) return [];
  const {
    quote,
    quoteHash,
    utf16: [start, end],
  } = parsed.data;
  if (
    end > p.text.length ||
    p.text.slice(start, end) !== quote ||
    digest(quote) !== quoteHash ||
    p.text.indexOf(quote) !== p.text.lastIndexOf(quote) ||
    !admissibleQuote(p.text, start, end)
  )
    return [];
  return [proposal.parse({ claim: quote, quote, objective: 0, citation: 1, stance: 'support' })];
});
const review = revise(
  ['Check PDF extraction'],
  [],
  proposals,
  [
    {
      source: 'grobid',
      work: pdfHash,
      text: p.text,
      observed: new Date().toISOString(),
      current: true,
    },
  ],
  1,
);
console.log(
  JSON.stringify(
    review.claims.map((c) => ({
      paragraphIndex: p.index,
      pages: [...new Set(coords.map((box) => box[0]))],
      start: c.evidence[0].start,
      end: c.evidence[0].end,
      quoteHash: c.evidence[0].quoteHash,
      status: c.status,
    })),
  ),
);
