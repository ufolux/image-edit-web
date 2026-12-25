import factory from 'libheif-js/libheif-wasm/libheif.js';
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import { decodeHeic, type HeifFactory } from './heic-decode';

let wasm: Promise<ArrayBuffer> | undefined;

self.onmessage = async (e: MessageEvent<ArrayBuffer>) => {
  try {
    wasm ??= fetch(wasmUrl).then((r) => {
      if (!r.ok) throw new Error(`wasm ${r.status}`);
      return r.arrayBuffer();
    });
    const out = await decodeHeic(factory as unknown as HeifFactory, await wasm, new Uint8Array(e.data));
    self.postMessage(out, { transfer: [out.data.buffer] });
  } catch (err) {
    wasm = undefined;
    self.postMessage({ error: String(err) });
  }
};
