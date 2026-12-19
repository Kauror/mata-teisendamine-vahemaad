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
// The element's shape and width in CSS pixels, which set the zoom limits.
type Frame = { aspect: number; px: number };

// The only "hand-drawn" touch (KO 19.12: clean, at most a very slight
// jiggle): each grid line bows by up to this many board units (1 = the gap
// between two points). 0 draws straight lines.
export const PUNKTID_JIGGLE = 0.04;

// Zoom limits, as the gap between two points on screen (KO 19.12: zooming in
// without end broke the board). A board opens at a comfortable tap size;
// zoomed in fully a gap is about two finger widths; zoomed out fully the
// whole board fits.
const START_GAP_PX = 30;
const MAX_GAP_PX = 60;
const TAP_SLOP_PX = 10;

// Points across at the closest zoom, for an element `px` wide.
function minWidth(size: number, px: number) {
  return Math.min(size + 1, Math.max(4, px / MAX_GAP_PX));
}

// Keeps the camera on the board and inside the zoom limits. Zoomed out as far
// as it goes, the whole board shows along the element's longer side and is
// centred along the other, so the board never leaves the screen.
export function clampView(view: View, size: number, frame: Frame): View {
  const full = size + 1;
  const aspect = frame.aspect > 0 && Number.isFinite(frame.aspect) ? frame.aspect : 1;
  const maxW = Math.max(full, full / aspect);
  const wanted = Number.isFinite(view.w) ? view.w : maxW;
  const w = Math.min(maxW, Math.max(minWidth(size, frame.px), wanted));
  const axis = (start: number, span: number) => {
    if (span >= full) return (size - 1) / 2 - span / 2;
    return Math.min(size - span, Math.max(-1, Number.isFinite(start) ? start : -1));
  };
  return { w, x: axis(view.x, w), y: axis(view.y, w * aspect) };
}

function centredOn(x: number, y: number, w: number, size: number, frame: Frame): View {
  return clampView({ x: x - w / 2, y: y - (w * frame.aspect) / 2, w }, size, frame);
}

// Zooms by `factor` keeping the board point under (fx, fy) — fractions of the
// element — in place. The width is clamped first, so at a limit the view
// stops instead of drifting.
export function zoomView(view: View, size: number, frame: Frame, fx: number, fy: number, factor: number): View {
  const px = view.x + fx * view.w;
  const py = view.y + fy * view.w * frame.aspect;
  const w = clampView({ ...view, w: view.w * factor }, size, frame).w;
  return clampView({ x: px - fx * w, y: py - fy * w * frame.aspect, w }, size, frame);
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
  // The handlers (and the wheel listener, attached once) read the camera and
  // the frame from refs, never from a render's stale copy.
  const frameRef = useRef<Frame>({ aspect: 1, px: 0 });
  const [frame, setFrame] = useState<Frame>(frameRef.current);
  const [view, setViewState] = useState<View>(() => {
    const focus = game.lastDot ?? { x: (size - 1) / 2, y: (size - 1) / 2 };
    return centredOn(focus.x, focus.y, 13, size, frameRef.current);
  });
  const viewRef = useRef(view);
  const setView = useCallback((next: (current: View) => View) => {
    viewRef.current = next(viewRef.current);
    setViewState(viewRef.current);
  }, []);
  const measured = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [moving, setMoving] = useState(false);
  const gesture = useRef<{ startX: number; startY: number; moved: boolean; pinch: number | null }>({ startX: 0, startY: 0, moved: false, pinch: null });

  // Follow the element's size (rotation, browser bars coming and going),
  // keeping the centre of the view where it was.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const previous = frameRef.current;
      const next = { aspect: rect.height / rect.width, px: rect.width };
      if (Math.abs(previous.aspect - next.aspect) < 0.001 && Math.abs(previous.px - next.px) < 0.5) return;
      frameRef.current = next;
      setFrame(next);
      // The first measure opens at a comfortable tap size along the shorter
      // side, round the last move.
      const first = !measured.current;
      measured.current = true;
      setView((current) => {
        const cx = current.x + current.w / 2;
        const cy = current.y + (current.w * previous.aspect) / 2;
        const w = first ? Math.min(rect.width, rect.height) / START_GAP_PX / Math.min(1, next.aspect) : current.w;
        return centredOn(cx, cy, w, size, next);
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [size, setView]);

  useEffect(() => {
    if (jumpSignal === 0) return;
    const focus = game.lastDot;
    if (focus) setView((current) => centredOn(focus.x, focus.y, current.w, size, frameRef.current));
    // Only the button moves the camera; a new dot from polling does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpSignal]);

  const toBoard = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const current = viewRef.current;
    return {
      x: current.x + ((clientX - rect.left) / rect.width) * current.w,
      y: current.y + ((clientY - rect.top) / rect.height) * current.w * frameRef.current.aspect
    };
  };

  const zoomAround = useCallback((clientX: number, clientY: number, factor: number) => {
    const svg = svgRef.current;
    if (!svg || !Number.isFinite(factor) || factor <= 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const fx = (clientX - rect.left) / rect.width;
    const fy = (clientY - rect.top) / rect.height;
    setView((current) => zoomView(current, size, frameRef.current, fx, fy, factor));
  }, [size, setView]);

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
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > 0 && gesture.current.pinch) zoomAround((a.x + b.x) / 2, (a.y + b.y) / 2, gesture.current.pinch / distance);
      gesture.current.pinch = distance > 0 ? distance : gesture.current.pinch;
      return;
    }
    const g = gesture.current;
    if (!g.moved && Math.hypot(event.clientX - g.startX, event.clientY - g.startY) > TAP_SLOP_PX) {
      g.moved = true;
      setMoving(true);
    }
    if (g.moved) {
      const rect = svgRef.current!.getBoundingClientRect();
      if (rect.width <= 0) return;
      setView((current) => {
        const scale = current.w / rect.width;
        return clampView({ ...current, x: current.x - (event.clientX - last.x) * scale, y: current.y - (event.clientY - last.y) * scale }, size, frameRef.current);
      });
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
      if (event.deltaY === 0) return;
      zoomAround(event.clientX, event.clientY, event.deltaY > 0 ? 1.15 : 1 / 1.15);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAround]);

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
      viewBox={`${view.x} ${view.y} ${view.w} ${view.w * frame.aspect}`}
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
