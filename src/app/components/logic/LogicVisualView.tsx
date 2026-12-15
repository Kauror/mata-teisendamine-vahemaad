import type { LogicVisual } from '@/lib/logic/puzzles';

const ARROW_DIRECTION: Record<string, string> = { '↑': 'up', '↓': 'down', '←': 'left', '→': 'right' };

// A hedgehog program («2 × (→ ↓) ↑»). The four arrow glyphs come from
// different fonts on some phones, so they differed in size and spacing. Each
// arrow is drawn as the same «→» turned to its direction, in a box of its own;
// the real arrow stays in the text for copying and screen readers.
export function ProgramText({ text }: { text: string }) {
  return (
    <>
      {text.split(' ').map((token, index) => {
        const open = token.startsWith('(');
        const close = token.endsWith(')');
        const core = token.replace(/^\(|\)$/g, '');
        return (
          <span key={index} className='np-token'>
            {index ? ' ' : null}
            {open ? '(' : null}
            {ARROW_DIRECTION[core.replace('\uFE0E', '')] ? <span className={`np-arrow np-arrow-${ARROW_DIRECTION[core.replace('\uFE0E', '')]}`}>{core}</span> : core}
            {close ? ')' : null}
          </span>
        );
      })}
    </>
  );
}

const ORDINAL = ['1.', '2.', '3.', '4.', '5.'];

// What a screen reader says for a grid: each row's cells in turn.
function gridSpeech(size: number, cell: (index: number) => string) {
  return Array.from({ length: size }, (_, row) => `${ORDINAL[row]} rida: ${Array.from({ length: size }, (__, column) => cell(row * size + column)).join(', ')}`).join('; ');
}

function place(size: number, cell: number) {
  return `${ORDINAL[Math.floor(cell / size)]} rida, ${ORDINAL[cell % size]} veerg`;
}

// The drawing of one Nuputamine puzzle. No hooks and no 'use client': the
// runner draws it while the child solves, and the result screens (AnswerReview)
// draw it again from the saved question. `revealed` shows the solution: the
// missing piece filled in, or the hedgehog's path.
export default function LogicVisualView({ visual, revealed = false, answer = '' }: { visual: LogicVisual; revealed?: boolean; answer?: string }) {
  if (visual.kind === 'none') return null;

  if (visual.kind === 'sequence') {
    const spoken = visual.items.map((item, index) => (index === visual.gap ? 'küsimärk' : item)).join(', ');
    return (
      <div className={visual.numeric ? 'np-sequence np-sequence-numeric' : 'np-sequence'} role='img' aria-label={`Rida: ${spoken}`}>
        {visual.items.map((item, index) => (
          index === visual.gap
            ? <span key={index} className={revealed ? 'np-chip np-chip-gap np-solved' : 'np-chip np-chip-gap'}>{revealed ? answer : '?'}</span>
            : <span key={index} className='np-chip'>{item}</span>
        ))}
      </div>
    );
  }

  if (visual.kind === 'grid') {
    const boxEdge = (cell: number) => {
      if (!visual.boxes) return '';
      const row = Math.floor(cell / visual.size);
      const column = cell % visual.size;
      return `${column === 1 ? ' np-box-right' : ''}${row === 1 ? ' np-box-bottom' : ''}`;
    };
    return (
      <div className={`np-grid np-grid-${visual.size} np-sudoku`} role='img' aria-label={`Ruudustik ${visual.size} korda ${visual.size}. ${gridSpeech(visual.size, (cell) => (cell === visual.target ? (revealed ? answer : 'küsimärk') : visual.cells[cell] || 'tühi'))}`}>
        {visual.cells.map((value, cell) => (
          cell === visual.target
            ? <span key={cell} className={`np-cell np-cell-target${revealed ? ' np-solved' : ''}${boxEdge(cell)}`}>{revealed ? answer : '?'}</span>
            : <span key={cell} className={`np-cell${boxEdge(cell)}`}>{value}</span>
        ))}
      </div>
    );
  }

  if (visual.kind === 'path') {
    const marks = new Map(visual.marks.map((mark) => [mark.cell, mark.label]));
    const end = visual.trace[visual.trace.length - 1];
    return (
      <div className='np-path'>
        {visual.program ? <p className='np-program' aria-label={`Käsud: ${visual.program}`}><ProgramText text={visual.program} /></p> : null}
        <div className={`np-grid np-grid-${visual.size} np-map`} role='img' aria-label={[
          `Kaart ${visual.size} korda ${visual.size}`,
          `siil: ${place(visual.size, visual.start)}`,
          ...(visual.goal === null ? [] : [`õun: ${place(visual.size, visual.goal)}`]),
          ...visual.marks.map((mark) => `${mark.label}: ${place(visual.size, mark.cell)}`)
        ].join('. ')}>
          {Array.from({ length: visual.size * visual.size }, (_, cell) => {
            const onTrace = revealed && visual.trace.includes(cell);
            const className = `np-cell${onTrace ? ' np-trace' : ''}${revealed && cell === end ? ' np-solved' : ''}`;
            const content = cell === visual.start ? '🦔' : cell === visual.goal ? '🍎' : marks.get(cell) ?? '';
            return <span key={cell} className={marks.has(cell) ? `${className} np-cell-mark` : className}>{content}</span>;
          })}
        </div>
      </div>
    );
  }

  if (visual.kind === 'clues') {
    return (
      <div className='np-clues'>
        <p className='np-scene'>{visual.scene}</p>
        <ul>
          {visual.clues.map((clue) => <li key={clue}>{clue}</li>)}
        </ul>
      </div>
    );
  }

  return (
    <div className='np-equations'>
      {visual.lines.map((line) => <p key={line}>{line}</p>)}
    </div>
  );
}
