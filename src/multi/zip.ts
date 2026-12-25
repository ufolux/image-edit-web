import { Zip, ZipPassThrough } from 'fflate';

/** 图片本身已经压缩过，ZIP 里直接存放，不再压缩。 */
export async function zipFiles(items: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => { if (err) failed = err; else parts.push(chunk as Uint8Array<ArrayBuffer>); });
  for (const { name, blob } of items) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(new Uint8Array(await blob.arrayBuffer()), true);
  }
  zip.end();
  if (failed) throw failed;
  return new Blob(parts, { type: 'application/zip' });
}
