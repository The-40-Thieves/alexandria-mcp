import { z } from 'zod';

const instant = z.iso.datetime({ offset: true });
export function datedCapture(cutoff: string, retrievedAt: string, snapshotAt?: string | null) {
  const requested = instant.parse(cutoff);
  const received = instant.parse(retrievedAt);
  const capture = instant.safeParse(snapshotAt);
  const available =
    capture.success &&
    Date.parse(capture.data) <= Math.min(Date.parse(requested), Date.parse(received));
  return { cutoff: requested, retrievedAt: received, snapshotAt: snapshotAt ?? null, available };
}

export const observation = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('manual'),
    previous: z.string().regex(/^[a-f0-9]{64}$/),
    current: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.object({
    provider: z.literal('firecrawl'),
    status: z.enum(['new', 'same', 'changed', 'removed', 'error']),
  }),
  z.object({
    provider: z.literal('exa'),
    hasChange: z.boolean(),
    previousFetchedAt: instant.nullable(),
    fetchedAt: instant,
  }),
]);
export function needsReview(event: z.infer<typeof observation>) {
  switch (event.provider) {
    case 'manual':
      return event.previous !== event.current;
    case 'firecrawl':
      return ['changed', 'removed'].includes(event.status);
    case 'exa':
      return (
        event.hasChange &&
        !!event.previousFetchedAt &&
        Date.parse(event.previousFetchedAt) < Date.parse(event.fetchedAt)
      );
  }
}
