export type Format = 'png' | 'jpeg' | 'webp';
export const EXT: Record<Format, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

export function formatFor(mime: string): Format {
  return mime === 'image/jpeg' ? 'jpeg' : mime === 'image/webp' ? 'webp' : 'png';
}

export function outputName(name: string, format: Format, suffix: string): string {
  const stem = name.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'image';
  return `${stem}-${suffix}.${EXT[format]}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}
