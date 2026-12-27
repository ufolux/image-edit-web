import { describe, expect, it } from 'vitest';
import { LOUPE, loupeAt, loupeScale } from '../src/core/loupe';

describe('放大镜', () => {
  it('不管角在哪里，都完整露在画面里，也不会盖住手指', () => {
    for (const [w, h] of [[390, 300], [360, 240], [1050, 750]]) {
      for (let x = 0; x <= w; x += 10) for (let y = 0; y <= h; y += 10) {
        const c = loupeAt({ x, y }, w, h);
        const r = LOUPE / 2;
        expect(c.x - r >= 0 && c.x + r <= w && c.y - r >= 0 && c.y + r <= h, `${w}×${h} ${x},${y}`).toBe(true);
        expect(Math.hypot(c.x - x, c.y - y), `${w}×${h} ${x},${y}`).toBeGreaterThan(r + 20);
      }
    }
  });
  it('比画面更大，小图不会放得过头', () => {
    expect(loupeScale(0.1)).toBeCloseTo(0.3);
    for (const z of [0.05, 0.5, 1, 4, 10]) expect(loupeScale(z)).toBeGreaterThan(z);
    expect(loupeScale(4)).toBe(8);
  });
});
