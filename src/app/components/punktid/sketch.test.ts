import { describe, expect, it } from 'vitest';
import { hash01, sketchDot, sketchLine, sketchOutline } from '@/app/components/punktid/sketch';

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const pairs = (d: string) => {
  const n = numbers(d);
  return Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i], n[2 * i + 1]] as const);
};

describe('Punktid hand-drawn look', () => {
  it('draws the same every time, so nothing flickers on redraw or zoom', () => {
    expect(sketchLine(3, 0, 3, 44, 3)).toBe(sketchLine(3, 0, 3, 44, 3));
    expect(sketchDot(7, 9, 0.22)).toBe(sketchDot(7, 9, 0.22));
    expect(sketchDot(7, 9, 0.22)).not.toBe(sketchDot(8, 9, 0.22).replace(/8/g, '7'));
    expect(hash01(1, 2)).toBe(hash01(1, 2));
  });

  it('keeps grid lines within a hair of the true line', () => {
    for (let seed = 0; seed < 90; seed += 1) {
      for (const [x] of pairs(sketchLine(seed % 45, 0, seed % 45, 44, seed))) expect(Math.abs(x - (seed % 45))).toBeLessThanOrEqual(0.03);
    }
  });

  it('keeps a dot centred on its point, nearly round', () => {
    for (let x = 0; x < 45; x += 7) {
      for (const [px, py] of pairs(sketchDot(x, 11, 0.22))) {
        const r = Math.hypot(px - x, py - 11);
        expect(r).toBeGreaterThan(0.22 * 0.8);
        expect(r).toBeLessThan(0.22 * 1.2);
      }
    }
  });

  it('draws a capture outline near its wall dots', () => {
    const ring: Array<[number, number]> = [[3, 2], [4, 3], [3, 4], [2, 3]];
    const points = pairs(sketchOutline(ring));
    expect(points.length).toBe(ring.length + 2);
    for (const [x, y] of points) expect(ring.some(([rx, ry]) => Math.hypot(rx - x, ry - y) < 0.3)).toBe(true);
    expect(sketchOutline(ring, 0)).toBe('M3 2L4 3L3 4L2 3Z');
  });
});
