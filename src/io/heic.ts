import type { Pixels } from './heic-decode';

let worker: Worker | undefined;
let queue: Promise<unknown> = Promise.resolve();

/** 在后台线程里解码，一次一张，页面不会卡住。 */
export function heicToBitmap(file: Blob): Promise<ImageBitmap> {
  const job = queue.then(async () => {
    worker ??= new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
    const w = worker;
    const bytes = await file.arrayBuffer();
    const out = await new Promise<Pixels>((ok, fail) => {
      w.onmessage = (e: MessageEvent<Pixels & { error?: string }>) => (e.data.error ? fail(new Error(e.data.error)) : ok(e.data));
      w.onerror = (e) => { worker = undefined; fail(new Error(e.message || 'HEIC worker failed')); };
      w.postMessage(bytes, [bytes]);
    });
    return createImageBitmap(new ImageData(out.data, out.width, out.height));
  });
  queue = job.catch(() => {});
  return job;
}
