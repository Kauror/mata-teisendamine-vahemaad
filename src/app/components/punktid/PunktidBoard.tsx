'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { GameView } from '@/lib/punktid/api';

// The Punktid board: graph paper with dots on the intersections, drawn as one
// SVG that fills the screen and whose viewBox is the camera. At full view 45
// points across a phone are ~8 px apart, so it opens zoomed in round the last
// dot: one finger pans, two fingers pinch, a wheel zooms. A tap (no drag) on
// a free point is reported to the page; nothing is sent from here.

// The camera: the top-left board point shown and how many board units fit
// across. The height follows the board element's shape (`aspect` = its
// height / width), so the board fills the whole screen, portrait or not.
type View = { x: number; y: number; w: number };

// The only "hand-drawn" touch (KO 19.12: clean, at most a very slight
// jiggle): each grid line bows by up to this many board units (1 = the gap
// between two points). 0 draws straight lines.
export const PUNKTID_JIGGLE = 0.04;

const MIN_W = 6;
// Points across a phone when a board opens (zoomed round the last move).
const START_W = 13;
const TAP_SLOP_PX = 10;

// Keeps the camera on the board. Zoomed out as far as it goes, the whole
// board shows along the element's shorter side and is centred along the other.
export function clampView(view: View, size: number, aspect = 1): View {
  const full = size + 1;
  const maxW = Math.max(full, full / aspect);
  const w = Math.min(maxW, Math.max(MIN_W, view.w));
  const h = w * aspect;
  const axis = (start: number, span: number) => (span >= full ? (size - 1) / 2 - span / 2 : Math.min(size - span, Math.max(-1, start)));
  return { w, x: axis(view.x, w), y: axis(view.y, h) };
}

function centredOn(x: number, y: number, w: number, size: number, aspect: number): View {
  return clampView({ x: x - w / 2, y: y - (w * aspect) / 2, w }, size, aspect);
}

type Props = {
  game: GameView;
  preview: { x: number; y: number } | null;
  canPlace: boolean;
  onTap: (x: number, y: number) => void;
  // Changing this number recentres on the last dot.
  jumpSignal: number;
};

export default function PunktidBoard({ game, preview, canPlace, onTap, jumpSignal }: Props) {
  const { size } = game;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [aspect, setAspect] = useState(1);
  const aspectRef = useRef(1);
  const measured = useRef(false);
  const [view, setView] = useState<View>(() => {
    const focus = game.lastDot ?? { x: (size - 1) / 2, y: (size - 1) / 2 };
    return centredOn(focus.x, focus.y, START_W, size, 1);
  });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [moving, setMoving] = useState(false);
  const gesture = useRef<{ startX: number; startY: number; moved: boolean; pinch: number | null }>({ startX: 0, startY: 0, moved: false, pinch: null });

  // Follow the element's shape (rotation, browser bars coming and going),
  // keeping the centre of the view where it was.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next = rect.height / rect.width;
      const previous = aspectRef.current;
      if (Math.abs(previous - next) < 0.001) return;
      aspectRef.current = next;
      setAspect(next);
      // The first measure opens START_W points along the shorter side, so a
      // tablet or a landscape screen is not zoomed in as far as a phone.
      const first = !measured.current;
      measured.current = true;
      setView((view) => centredOn(view.x + view.w / 2, view.y + (view.w * previous) / 2, first ? START_W / Math.min(1, next) : view.w, size, next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [size]);

  useEffect(() => {
    if (jumpSignal === 0) return;
    const focus = game.lastDot;
    if (focus) setView((current) => centredOn(focus.x, focus.y, current.w, size, aspect));
    // Only the button moves the camera; a new dot from polling does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpSignal]);

  const unitsPerPixel = useCallback(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? view.w / rect.width : 0;
  }, [view.w]);

  const toBoard = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: view.x + ((clientX - rect.left) / rect.width) * view.w, y: view.y + ((clientY - rect.top) / rect.height) * view.w * aspect };
  };

  const zoomAround = (clientX: number, clientY: number, factor: number) => {
    setView((current) => {
      const rect = svgRef.current!.getBoundingClientRect();
      const fx = (clientX - rect.left) / rect.width;
      const fy = (clientY - rect.top) / rect.height;
      const px = current.x + fx * current.w;
      const py = current.y + fy * current.w * aspect;
      const w = current.w * factor;
      return clampView({ x: px - fx * w, y: py - fy * w * aspect, w }, size, aspect);
    });
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) gesture.current = { startX: event.clientX, startY: event.clientY, moved: false, pinch: null };
    else {
      setMoving(true);
      gesture.current.moved = true;
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const last = pointers.current.get(event.pointerId);
    if (!last) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && gesture.current.pinch) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > 0) zoomAround((a.x + b.x) / 2, (a.y + b.y) / 2, gesture.current.pinch / distance);
      gesture.current.pinch = distance;
      return;
    }
    const g = gesture.current;
    if (!g.moved && Math.hypot(event.clientX - g.startX, event.clientY - g.startY) > TAP_SLOP_PX) {
      g.moved = true;
      setMoving(true);
    }
    if (g.moved) {
      const scale = unitsPerPixel();
      const dx = (event.clientX - last.x) * scale;
      const dy = (event.clientY - last.y) * scale;
      setView((current) => clampView({ ...current, x: current.x - dx, y: current.y - dy }, size, aspect));
    }
  };

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    const had = pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current.pinch = null;
    if (pointers.current.size === 0) setMoving(false);
    if (!had || pointers.current.size > 0 || gesture.current.moved || !canPlace) return;
    const point = toBoard(event.clientX, event.clientY);
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    if (x >= 0 && y >= 0 && x < size && y < size && game.cells[y * size + x] === '.') onTap(x, y);
  };

  const onPointerCancel = (event: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    gesture.current.moved = true;
    gesture.current.pinch = null;
    if (pointers.current.size === 0) setMoving(false);
  };

  // Wheel zoom (desktop); passive listeners cannot preventDefault, so it is
  // attached by hand.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAround(event.clientX, event.clientY, event.deltaY > 0 ? 1.15 : 1 / 1.15);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  const grid = useMemo(() => {
    let thin = '';
    let strong = '';
    const end = size - 1;
    const mid = end / 2;
    for (let i = 0; i < size; i += 1) {
      // A fixed bow per line (no randomness: the same on every render).
      const bowX = PUNKTID_JIGGLE * Math.sin(i * 2.3 + 0.7);
      const bowY = PUNKTID_JIGGLE * Math.sin(i * 1.7 + 2.1);
      const line = bowX === 0 && bowY === 0
        ? `M${i} 0V${end}M0 ${i}H${end}`
        : `M${i} 0Q${(i + 2 * bowX).toFixed(3)} ${mid} ${i} ${end}M0 ${i}Q${mid} ${(i + 2 * bowY).toFixed(3)} ${end} ${i}`;
      if (i % 5 === 0 || i === end) strong += line;
      else thin += line;
    }
    return { thin, strong };
  }, [size]);

  const dots = useMemo(() => {
    const list: Array<{ x: number; y: number; seat: 0 | 1; captured: boolean }> = [];
    for (let i = 0; i < game.cells.length; i += 1) {
      const c = game.cells[i];
      if (c === 'a' || c === 'b' || c === 'A' || c === 'B') {
        list.push({ x: i % size, y: Math.floor(i / size), seat: c === 'a' || c === 'A' ? 0 : 1, captured: c === 'A' || c === 'B' });
      }
    }
    return list;
  }, [game.cells, size]);

  // "+N" over the areas the newest move captured.
  const pops = game.captures
    .filter((capture) => capture.move === game.moveCount && capture.dots.length > 0 && capture.outline.length > 0)
    .map((capture) => {
      const xs = capture.outline.map(([x]) => x);
      const ys = capture.outline.map(([, y]) => y);
      return { by: capture.by, n: capture.dots.length, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.min(...ys) - 0.4 };
    });

  return (
    <svg
      ref={svgRef}
      className={`pk-board pk-s0-${game.colors[0]} pk-s1-${game.colors[1]}`}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.w * aspect}`}
      role='img'
      aria-label={`Mängulaud ${size} × ${size}`}
      data-zoom={view.w.toFixed(1)}
      data-moving={moving ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <rect className='pk-paper' x={-1} y={-1} width={size + 1} height={size + 1} />
      <g className='pk-pencil'>
        <path className='pk-grid' d={grid.thin} />
        <path className='pk-grid pk-grid-strong' d={grid.strong} />
        {game.captures.map((capture, index) => (
          <polygon key={index} className={`pk-area pk-area-${capture.by}`} points={capture.outline.map(([x, y]) => `${x},${y}`).join(' ')} />
        ))}
        {dots.map((dot) => (dot.captured ? (
          <g key={`${dot.x}-${dot.y}`} className={`pk-dead pk-dot-${dot.seat}`}>
            <circle cx={dot.x} cy={dot.y} r={0.22} />
            <path d={`M${dot.x - 0.1} ${dot.y - 0.1}L${dot.x + 0.1} ${dot.y + 0.1}M${dot.x + 0.1} ${dot.y - 0.1}L${dot.x - 0.1} ${dot.y + 0.1}`} />
          </g>
        ) : (
          <circle key={`${dot.x}-${dot.y}`} className={`pk-dot pk-dot-${dot.seat}`} cx={dot.x} cy={dot.y} r={0.22} />
        )))}
      </g>
      {game.lastDot && (
        <g className={`pk-last pk-dot-${game.lastDot.seat}`}>
          <circle className='pk-ripple' key={`r-${game.moveCount}`} cx={game.lastDot.x} cy={game.lastDot.y} r={0.2} />
          <circle className='pk-last-ring' cx={game.lastDot.x} cy={game.lastDot.y} r={0.42} />
        </g>
      )}
      {pops.map((pop, index) => (
        <text key={`${game.moveCount}-${index}`} className={`pk-pop pk-dot-${pop.by}`} x={pop.x} y={pop.y} textAnchor='middle'>+{pop.n}</text>
      ))}
      {preview && <circle className={`pk-preview pk-dot-${game.mySeat ?? 0}`} cx={preview.x} cy={preview.y} r={0.28} />}
    </svg>
  );
}
