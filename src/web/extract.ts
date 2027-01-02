// Run HTML and PDF jobs on separate lazy workers. A timeout or crash only
// abandons that worker's queue. A late exit must never drop its replacement.
// Reject HTML work when isolation is unavailable.
import { Worker } from 'node:worker_threads';
import type { ExtractedHtml, ExtractJobMessage, ExtractJobResult } from './extractWorker.ts';
import { checkHtmlBytes, EXTRACTION_LIMITS } from './htmlLimits.ts';
import type { ExtractedPdf } from './pdf.ts';
import type { SourceOutputs, SourceRequest } from './sourceHtml.ts';

export type { ExtractedHtml };

const PDF_TIMEOUT_MS = 30_000;
type Pool = 'html' | 'pdf';
const workers = new Map<Pool, Worker>();
interface PendingJob {
  resolve: (result: ExtractJobResult) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  // Final wave (C4): which worker this job was posted to. A timed-out
  // worker's 'exit' fires asynchronously, well after extractHtml() has
  // already started a replacement and posted new jobs to it, and the
  // handlers used to reject EVERY pending job and clear the singleton
  // unconditionally - killing jobs that belonged to the healthy
  // replacement and leaving the module without a worker it had just
  // started. Handlers now settle only their own worker's jobs.
  worker: Worker;
}

interface WorkerMessage {
  id: number;
  result?: ExtractJobResult;
  error?: string;
}

let nextJobId = 1;
const pending = new Map<number, PendingJob>();

// extract.ts's own import.meta.url ends in .ts under native `.ts` execution
// (src/) and .js after `npm run build` (dist/); extractWorker.ts sits next
// to it and is compiled/copied the same way, so deriving the sibling's
// extension from THIS file's own extension - rather than hardcoding one -
// is what makes `new Worker(...)` resolve correctly from both src/ and
// dist/, proven in this task's report by running dist/index.js directly.
function workerScriptUrl(): URL {
  const ext = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
  return new URL(`./extractWorker${ext}`, import.meta.url);
}

function pendingCountFor(w: Worker): number {
  let n = 0;
  for (const job of pending.values()) if (job.worker === w) n += 1;
  return n;
}

function settlePending(id: number, err: Error | undefined, result: ExtractJobResult | undefined) {
  const job = pending.get(id);
  if (!job) return;
  pending.delete(id);
  clearTimeout(job.timer);
  // Back to idle once the last in-flight job on THAT worker settles: unref
  // so it no longer blocks an otherwise-finished process from exiting.
  if (pendingCountFor(job.worker) === 0) job.worker.unref();
  if (err) job.reject(err);
  else if (result) job.resolve(result);
}

// Rejects only the jobs posted to `w` (final wave, C4).
function rejectPendingFor(w: Worker, err: Error): void {
  for (const [id, job] of [...pending]) {
    if (job.worker === w) settlePending(id, err, undefined);
  }
}

function rejectAllPending(err: Error): void {
  for (const id of [...pending.keys()]) settlePending(id, err, undefined);
}
function forgetWorker(w: Worker) {
  for (const [pool, active] of workers) if (active === w) workers.delete(pool);
}

function getWorker(pool: Pool): Worker {
  const active = workers.get(pool);
  if (active) return active;
  const w = new Worker(workerScriptUrl(), {
    workerData: { alexandriaExtraction: true },
    ...(pool === 'html'
      ? { resourceLimits: { maxOldGenerationSizeMb: EXTRACTION_LIMITS.oldSpaceMb } }
      : {}),
  });
  w.unref();
  w.on('message', (msg: WorkerMessage) => {
    if (pending.get(msg.id)?.worker === w)
      settlePending(msg.id, msg.error ? new Error(msg.error) : undefined, msg.result);
  });
  w.on('error', (err) => {
    forgetWorker(w);
    rejectPendingFor(w, err instanceof Error ? err : new Error(String(err)));
  });
  w.on('exit', (code) => {
    forgetWorker(w);
    rejectPendingFor(w, new Error(`extractHtml: worker exited with code ${code}`));
  });
  workers.set(pool, w);
  return w;
}

function abandon(w: Worker) {
  forgetWorker(w);
  w.unref();
  void w.terminate();
}

function runOnWorker(
  pool: Pool,
  buildMessage: (id: number) => ExtractJobMessage,
  transfer: readonly ArrayBuffer[] = [],
): Promise<ExtractJobResult> {
  const w = getWorker(pool);
  const timeout = pool === 'pdf' ? PDF_TIMEOUT_MS : EXTRACTION_LIMITS.timeoutMs;
  const id = nextJobId++;
  w.ref();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      abandon(w);
      rejectPendingFor(w, new Error(`Extraction worker timed out after ${timeout}ms`));
    }, timeout);
    timer.unref?.();
    pending.set(id, { worker: w, resolve, reject, timer });
    try {
      w.postMessage(buildMessage(id), transfer as ArrayBuffer[]);
    } catch (err) {
      settlePending(
        id,
        err instanceof Error ? err : new Error('Worker dispatch failed'),
        undefined,
      );
    }
  });
}

export async function extractHtml(html: string, url: string, fast = false): Promise<ExtractedHtml> {
  checkHtmlBytes(html);
  return (await runOnWorker('html', (id) => ({
    id,
    kind: 'html',
    html,
    url,
    fast,
  }))) as ExtractedHtml;
}

export async function extractSource<T extends SourceRequest>(
  html: string,
  request: T,
): Promise<SourceOutputs[T['op']]> {
  checkHtmlBytes(html);
  const result = await runOnWorker('html', (id) => ({ id, kind: 'source', html, request }));
  if (!('value' in result)) throw Error('Invalid source extraction result');
  return result.value as SourceOutputs[T['op']];
}

// Transfer the PDF buffer. The caller relinquishes it when the message is sent.
export async function extractPdfOffThread(bytes: Uint8Array, url: string): Promise<ExtractedPdf> {
  return (await runOnWorker('pdf', (id) => ({ id, kind: 'pdf', bytes, url }), [
    bytes.buffer as ArrayBuffer,
  ])) as ExtractedPdf;
}

export function abandonExtractWorkerForTests() {
  for (const w of workers.values()) abandon(w);
}
export async function resetExtractWorkerForTests(): Promise<void> {
  rejectAllPending(new Error('extractHtml: worker reset for tests'));
  const previous = Array.from(workers.values());
  workers.clear();
  await Promise.all(previous.map((w) => w.terminate()));
}
