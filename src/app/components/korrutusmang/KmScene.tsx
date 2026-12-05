// The painted background of a world: a dusk sky with the moon and stars,
// mountain ridges, dark tree lines and drifting fireflies. Everything is
// placed by CSS (.kmg-scene …); `data-world` lets each world recolour it when
// it is built. Purely decorative, so hidden from screen readers.

// Each world's own tree line and landmark (drawn as dark silhouettes).
const TREE: Record<number, string> = { 1: '🌲', 2: '🌾', 3: '🌲', 4: '🪨', 5: '🌲' };
const LANDMARK: Record<number, string> = { 3: '🌉', 4: '💎', 5: '🏰' };

const STARS = 9;
const TREES = 11;
const FIREFLIES = 7;

export default function KmScene({ world, variant }: { world: number; variant: 'map' | 'play' }) {
  return (
    <div className='kmg-scene' data-world={world} data-variant={variant} aria-hidden='true'>
      <span className='kmg-moon' />
      {Array.from({ length: STARS }, (_, index) => <span key={`s${index}`} className={`kmg-star kmg-star-${index + 1}`} />)}
      <span className='kmg-ridge kmg-ridge-far' />
      <span className='kmg-ridge kmg-ridge-near' />
      <span className='kmg-mist' />
      {LANDMARK[world] ? <span className='kmg-landmark'>{LANDMARK[world]}</span> : null}
      {Array.from({ length: TREES }, (_, index) => <span key={`t${index}`} className={`kmg-tree kmg-tree-${index + 1}`}>{TREE[world] ?? TREE[1]}</span>)}
      {Array.from({ length: FIREFLIES }, (_, index) => <span key={`f${index}`} className={`kmg-fly kmg-fly-${index + 1}`} />)}
    </div>
  );
}
