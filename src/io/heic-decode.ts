/** 用 libheif（WebAssembly）解码 HEIC。和运行环境无关，Worker 和单元测试共用。 */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (out: unknown) => void): void;
  free?(): void;
}
interface Heif { HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] } }
export type HeifFactory = (options: { wasmBinary: ArrayBuffer | Uint8Array }) => Heif | Promise<Heif>;

export interface Pixels { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }

export async function decodeHeic(factory: HeifFactory, wasmBinary: ArrayBuffer | Uint8Array, bytes: Uint8Array): Promise<Pixels> {
  const lib = await factory({ wasmBinary });
  const [image] = new lib.HeifDecoder().decode(bytes);
  if (!image) throw new Error('no image in HEIC file');
  const width = image.get_width();
  const height = image.get_height();
  const data = new Uint8ClampedArray(width * height * 4);
  await new Promise<void>((ok, fail) => image.display({ data, width, height }, (out) => (out ? ok() : fail(new Error('HEIC decode failed')))));
  image.free?.();
  return { data, width, height };
}
