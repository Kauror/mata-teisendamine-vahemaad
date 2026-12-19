// The Punktid board's slight hand-drawn look (KO 19.12: grid lines and the
// capture outline from look B, dots from look C of the hand-drawn mockup).
// Drawing only: every wobble comes from a hash of fixed numbers (the line, the
// point), so nothing moves between renders or zoom levels, and hit-testing
// still uses the exact grid points.

// How far a grid line strays sideways, in board units (1 = the gap between
// two points). 0 draws straight lines.
export const PUNKTID_LINE_WOBBLE = 0.02;
// How much a dot's edge strays from a circle, as a share of its radius
// (± half of this). 0 draws round dots.
export const PUNKTID_DOT_WOBBLE = 0.28;
// How far a capture outline's corners stray, in board units, and how far the
// pen runs past where the outline started (a share of its first side).
export const PUNKTID_OUTLINE_WOBBLE = 0.028;
export const PUNKTID_OUTLINE_OVERSHOOT = 0.18;

// A number in [0, 1) from integers, the same every time.
export function hash01(...parts: number[]) {
  let h = 0x9e3779b9;
  for (const part of parts) {
    h = Math.imul(h ^ Math.round(part * 1000), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

// A line from (x1, y1) to (x2, y2) drawn by hand: it bends gently every
// 1.5 units and starts and ends a hair off. `seed` tells lines apart.
export function sketchLine(x1: number, y1: number, x2: number, y2: number, seed: number, amp = PUNKTID_LINE_WOBBLE) {
  if (amp === 0) return `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len === 0) return '';
  const n = Math.max(2, Math.round(len / 1.5));
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const off = (hash01(seed, i, 1) - 0.5) * 2 * amp;
    // The ends run a little short or long along the line.
    const along = i === 0 || i === n ? (hash01(seed, i, 2) - 0.5) * 4 * amp : 0;
    points.push([x1 + (x2 - x1) * t + nx * off + ux * along, y1 + (y2 - y1) * t + ny * off + uy * along]);
  }
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 1; i <= n; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    d += `Q${f(ax)} ${f(ay)} ${f((ax + bx) / 2)} ${f((ay + by) / 2)}`;
  }
  return `${d}L${f(points[n][0])} ${f(points[n][1])}`;
}

// A dot at (x, y) as a slightly uneven filled circle, the same for that point
// every time.
export function sketchDot(x: number, y: number, r: number, amp = PUNKTID_DOT_WOBBLE) {
  if (amp === 0) return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
  const k = 10;
  const phase = hash01(x, y, 3) * Math.PI * 2;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < k; i += 1) {
    const t = phase + (i / k) * Math.PI * 2;
    const rr = r * (1 + (hash01(x, y, i + 10) - 0.5) * amp);
    points.push([x + Math.cos(t) * rr, y + Math.sin(t) * rr]);
  }
  const last = points[k - 1];
  let d = `M${f((last[0] + points[0][0]) / 2)} ${f((last[1] + points[0][1]) / 2)}`;
  for (let i = 0; i < k; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % k];
    d += `Q${f(p[0])} ${f(p[1])} ${f((p[0] + q[0]) / 2)} ${f((p[1] + q[1]) / 2)}`;
  }
  return `${d}Z`;
}

// A capture outline through its wall dots, drawn as one pen stroke whose
// corners stray a little and which runs slightly past its start.
export function sketchOutline(outline: Array<[number, number]>, amp = PUNKTID_OUTLINE_WOBBLE, overshoot = PUNKTID_OUTLINE_OVERSHOOT) {
  if (outline.length === 0) return '';
  const jig = ([x, y]: [number, number], salt: number): [number, number] =>
    amp === 0 ? [x, y] : [x + (hash01(x, y, salt) - 0.5) * 2 * amp, y + (hash01(x, y, salt + 1) - 0.5) * 2 * amp];
  const points = outline.map((p) => jig(p, 20));
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 1; i < points.length; i += 1) d += `L${f(points[i][0])} ${f(points[i][1])}`;
  if (amp === 0 || outline.length < 2) return `${d}Z`;
  const back = jig(outline[0], 22);
  const [sx, sy] = outline[0];
  const [tx, ty] = outline[1];
  return `${d}L${f(back[0])} ${f(back[1])}L${f(sx + (tx - sx) * overshoot)} ${f(sy + (ty - sy) * overshoot)}`;
}
