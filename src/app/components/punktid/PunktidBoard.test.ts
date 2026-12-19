import { describe, expect, it } from 'vitest';
import { clampView, zoomView } from '@/app/components/punktid/PunktidBoard';

// The board camera (KO 19.12: zooming in without end broke the board).
const size = 45;
const phone = { aspect: 800 / 390, px: 390 };
const desktop = { aspect: 700 / 1200, px: 1200 };

describe('Punktid board camera', () => {
  it('stops zooming in at about 60 px between points, and the point under the finger stays put', () => {
    let view = clampView({ x: 10, y: 10, w: 13 }, size, phone);
    const under = (v: typeof view) => ({ x: v.x + 0.5 * v.w, y: v.y + 0.3 * v.w * phone.aspect });
    const start = under(view);
    for (let i = 0; i < 200; i += 1) view = zoomView(view, size, phone, 0.5, 0.3, 1 / 1.15);
    expect(view.w).toBeCloseTo(390 / 60, 5);
    expect(under(view).x).toBeCloseTo(start.x, 5);
    expect(under(view).y).toBeCloseTo(start.y, 5);
  });

  it('stops zooming out with the whole board on screen, centred, and never drifts off it', () => {
    for (const frame of [phone, desktop]) {
      let view = clampView({ x: 3, y: 3, w: 13 }, size, frame);
      for (let i = 0; i < 200; i += 1) view = zoomView(view, size, frame, 0.9, 0.1, 1.15);
      const h = view.w * frame.aspect;
      expect(view.x).toBeLessThanOrEqual(-1 + 1e-9);
      expect(view.y).toBeLessThanOrEqual(-1 + 1e-9);
      expect(view.x + view.w).toBeGreaterThanOrEqual(size - 1e-9);
      expect(view.y + h).toBeGreaterThanOrEqual(size - 1e-9);
      expect(Math.min(view.w, h)).toBeCloseTo(size + 1, 5);
    }
  });

  it('keeps a pan on the board and survives bad numbers', () => {
    const panned = clampView({ x: 500, y: -500, w: 10 }, size, phone);
    expect(panned.x).toBe(size - 10);
    expect(panned.y).toBe(-1);
    const broken = clampView({ x: Number.NaN, y: Number.POSITIVE_INFINITY, w: Number.NaN }, size, { aspect: Number.NaN, px: 0 });
    for (const value of Object.values(broken)) expect(Number.isFinite(value)).toBe(true);
    expect(zoomView(panned, size, phone, 0.5, 0.5, 1)).toEqual(panned);
  });
});
