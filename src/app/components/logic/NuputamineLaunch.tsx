import Link from 'next/link';
import type { ReactNode } from 'react';

// Nuputamine's own door on the child's page (Kaur 15.12: "an animated button,
// maths and mystics"): a night-violet panel where a glowing sigil of maths
// runes turns in two rings, number glyphs drift up like sparks and a pale
// light sweeps across. Shown only once the parent has turned Nuputamine on,
// because the card only exists then. Motion stops under prefers-reduced-motion;
// there is no sound.

// Runes on the sigil's outer ring and its inner ring, placed by angle.
const OUTER_RUNES = ['∑', '7', 'π', '△', '3', '√', '∞', '9', '÷', '○', '5', '×'];
const INNER_RUNES = ['+', '?', '=', '−', '!', '%'];
// Glyphs that float up behind the title.
const DRIFT_GLYPHS = ['π', '∞', '7', '√', '?', '∑', '3', '÷'];

function ring(runes: string[], radius: number, className: string) {
  return runes.map((rune, index) => (
    <text
      key={`${rune}-${index}`}
      className={className}
      transform={`rotate(${(360 / runes.length) * index}) translate(0 ${-radius})`}
      textAnchor='middle'
      dominantBaseline='central'
    >{rune}</text>
  ));
}

export default function NuputamineLaunch({ href, doneToday, offlineNote }: { href: string; doneToday: number; offlineNote: ReactNode }) {
  return (
    <Link className='ngl-launch' href={href} aria-label={`Nuputamine${doneToday ? `, täna tehtud ${doneToday} ${doneToday === 1 ? 'kord' : 'korda'}` : ''}`}>
      <span className='ngl-launch-sky' aria-hidden='true'>
        {DRIFT_GLYPHS.map((glyph, index) => <span key={index} className={`ngl-launch-glyph ngl-launch-glyph-${index + 1}`}>{glyph}</span>)}
        {Array.from({ length: 6 }, (_, index) => <span key={index} className={`ngl-launch-spark ngl-launch-spark-${index + 1}`} />)}
        <span className='ngl-launch-shine' />
      </span>
      <span className='ngl-launch-sigil' aria-hidden='true'>
        <svg viewBox='-50 -50 100 100' focusable='false'>
          <g className='ngl-sigil-outer'>
            <circle r='47' className='ngl-sigil-line ngl-sigil-dash' />
            <circle r='33' className='ngl-sigil-line' />
            {ring(OUTER_RUNES, 40, 'ngl-sigil-rune')}
          </g>
          <g className='ngl-sigil-inner'>
            {/* Invisible, so both rings share the same box and turn about the centre. */}
            <circle r='47' className='ngl-sigil-bounds' />
            <rect x='-20' y='-20' width='40' height='40' className='ngl-sigil-line' />
            <rect x='-20' y='-20' width='40' height='40' transform='rotate(45)' className='ngl-sigil-line' />
            <circle r='20' className='ngl-sigil-line ngl-sigil-faint' />
            {ring(INNER_RUNES, 26, 'ngl-sigil-rune ngl-sigil-rune-small')}
          </g>
          <circle r='11' className='ngl-sigil-core' />
          <text className='ngl-sigil-eye' textAnchor='middle' dominantBaseline='central'>?</text>
        </svg>
      </span>
      <span className='ngl-launch-copy' aria-hidden='true'>
        <strong className='ngl-launch-title'>Nuputamine</strong>
        <small className='ngl-launch-sub'>Mõistatuste võlukunst</small>
      </span>
      <span className='ngl-launch-go' aria-hidden='true'>▶</span>
      {doneToday ? <span className='ngl-launch-done' aria-hidden='true'>✓{doneToday > 1 ? ` ${doneToday}×` : ''}</span> : null}
      {offlineNote}
    </Link>
  );
}
