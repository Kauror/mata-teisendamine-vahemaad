import type { KmVisual } from '@/lib/korrutusmang/types';

// The picture above a question: groups in baskets, rows, jumps on a number
// line, or things waiting to be shared. Drawn with emoji for now; the design
// phase replaces these with the game's own art.
export default function KmVisualView({ visual }: { visual: KmVisual }) {
  if (visual.kind === 'groups') {
    return (
      <div className='kmg-visual kmg-groups' aria-hidden='true'>
        {Array.from({ length: visual.groups }, (_, group) => (
          <span key={group} className='kmg-group'>
            {Array.from({ length: visual.size }, (_, item) => <span key={item}>{visual.emoji}</span>)}
          </span>
        ))}
      </div>
    );
  }
  if (visual.kind === 'array') {
    return (
      <div className='kmg-visual kmg-array' aria-hidden='true'>
        {Array.from({ length: visual.rows }, (_, row) => (
          <span key={row} className='kmg-array-row'>
            {Array.from({ length: visual.cols }, (_, col) => <span key={col}>{visual.emoji}</span>)}
          </span>
        ))}
      </div>
    );
  }
  if (visual.kind === 'jumps') {
    const stops = Array.from({ length: visual.count + 1 }, (_, index) => index * visual.step);
    return (
      <div className='kmg-visual kmg-jumps' aria-hidden='true'>
        {stops.map((value) => <span key={value} className='kmg-jump-stop'>{value}</span>)}
        <span className='kmg-jump-stop kmg-jump-next'>?</span>
      </div>
    );
  }
  return (
    <div className='kmg-visual kmg-share' aria-hidden='true'>
      <span className='kmg-share-pile'>
        {Array.from({ length: visual.total }, (_, item) => <span key={item}>{visual.emoji}</span>)}
      </span>
      <span className='kmg-share-people'>
        {Array.from({ length: visual.parts }, (_, person) => <span key={person}>{visual.person}</span>)}
      </span>
    </div>
  );
}
