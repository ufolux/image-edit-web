/** 从人脸的五个点推算头顶、下巴和歪斜，再用背景核对头顶。只是起点，最后由用户拖线确认。 */
import type { Face } from './face';
import type { Pt } from './geometry';

export interface Head {
  /** 头骨最高处（不算蓬起的头发）和下巴尖，都在脸的中线上 */
  crown: Pt;
  /** 头发最高处。有的国家量头高时从这里算起 */
  hair: Pt;
  chin: Pt;
  eyes: Pt;
  /** 头歪了多少度，顺时针为正 */
  roll: number;
  /** 左右转了多少：0 是正对镜头，±1 大约是侧过去一半 */
  turn: number;
}

interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function measureHead(f: Face, img?: Pixels): Head {
  const [el, er, nose, ml, mr] = f.pts;
  const eyes = mid(el, er);
  const mouth = mid(ml, mr);
  const span = { x: er.x - el.x, y: er.y - el.y };
  const gap = Math.hypot(span.x, span.y) || 1;
  const roll = (Math.atan2(span.y, span.x) * 180) / Math.PI;
  const ux = span.x / gap;
  const uy = span.y / gap;
  // 脸的“向下”方向和两眼连线垂直
  const down = { x: -uy, y: ux };
  const drop = (mouth.x - eyes.x) * down.x + (mouth.y - eyes.y) * down.y;
  const turn = (((nose.x - eyes.x) * ux + (nose.y - eyes.y) * uy) / gap) * 2;
  const along = (d: number): Pt => ({ x: eyes.x + down.x * d, y: eyes.y + down.y * d });
  // 常见的脸部比例：下巴在两眼下方约 1.66 个“眼到嘴”，头顶在上方约 1.7 个
  const chin = along(drop * 1.66);
  let up = drop * 1.7;
  const tops = img && hairTop(img, eyes, gap, drop * 3.6);
  const top = tops?.mid;
  // 头发顶比推算的头顶还低，说明推算高了；头发高出来很多，是发型，头骨顶仍按推算的
  if (top !== undefined) up = Math.min(up, Math.max(drop * 1.25, eyes.y - top));
  // 背景太花看不出发顶时，按普通头发的厚度估
  const hair = Math.max(up, tops ? eyes.y - tops.high : up * 1.08);
  return { crown: along(-up), hair: along(-hair), chin, eyes, roll, turn };
}

/** 从上往下看脸上方那几列，第一处和背景明显不同的地方就是头发顶。背景太花时不给结果。 */
export function hairTop(img: Pixels, eyes: Pt, gap: number, reach: number): { mid: number; high: number } | undefined {
  const { data, width, height } = img;
  const at = (x: number, y: number) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const from = Math.max(0, Math.round(eyes.y - reach));
  const to = Math.min(height - 1, Math.round(eyes.y));
  const tops: number[] = [];
  for (let k = -4; k <= 4; k++) {
    const x = Math.round(eyes.x + (k / 4) * gap * 0.45);
    if (x < 0 || x >= width) continue;
    const base = [0, 1, 2].map((c) => { let s = 0; for (let y = 0; y < 3; y++) s += at(x, Math.min(height - 1, from + y))[c]; return s / 3; });
    for (let y = from + 3; y < to - 2; y++) {
      const off = (yy: number) => at(x, yy).reduce((s, v, c) => s + Math.abs(v - base[c]), 0) > 75;
      if (off(y) && off(y + 1) && off(y + 2)) { tops.push(y); break; }
    }
  }
  if (tops.length < 7) return undefined;
  tops.sort((a, b) => a - b);
  // 各列差得太多，多半碰到了背景里的东西
  return tops[tops.length - 2] - tops[1] > gap * 0.5 ? undefined : { mid: tops[tops.length >> 1], high: tops[1] };
}
