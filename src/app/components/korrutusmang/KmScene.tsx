// The painted background of a world: a dusk sky with the moon and stars,
// mountain ridges, dark tree lines and drifting fireflies. Everything is
// placed by CSS (.kmg-scene …); `data-world` recolours it per world and each
// world has its own animated creatures. Purely decorative, so hidden from screen readers.

// Each world's own tree line and landmark (drawn as dark silhouettes).
const TREE: Record<number, string> = { 1: '🌲', 2: '🌾', 3: '🌲', 4: '🪨', 5: '🌲', 6: '🌲', 7: '🏠', 8: '🪨', 9: '🌴', 10: '🌲' };
const LANDMARK: Record<number, string> = { 3: '🌉', 4: '💎', 5: '🏰', 6: '🏔️', 7: '⛪', 8: '🏯', 9: '🏝️', 10: '🔭' };

// Each world's own living things (Kaur 5.12, art pass): small animated
// creatures and effects that make the place feel alive. CSS moves them.
const CRITTERS: Record<number, Array<{ emoji: string; kind: string }>> = {
  1: [{ emoji: '🦉', kind: 'owl' }, { emoji: '🍎', kind: 'apple' }, { emoji: '🍂', kind: 'leaf' }],
  2: [{ emoji: '🦋', kind: 'butterfly' }, { emoji: '🦋', kind: 'butterfly-2' }, { emoji: '🐇', kind: 'hare' }],
  3: [{ emoji: '🐟', kind: 'fish' }, { emoji: '🦆', kind: 'duck' }, { emoji: '🍂', kind: 'leaf' }],
  4: [{ emoji: '🦇', kind: 'bat' }, { emoji: '🦇', kind: 'bat-2' }, { emoji: '💎', kind: 'gem' }, { emoji: '💎', kind: 'gem-2' }],
  5: [{ emoji: '🦉', kind: 'flyer' }, { emoji: '📜', kind: 'page' }, { emoji: '✨', kind: 'spark' }, { emoji: '✨', kind: 'spark-2' }],
  6: [{ emoji: '🦅', kind: 'eagle' }, { emoji: '❄️', kind: 'snow' }, { emoji: '❄️', kind: 'snow-2' }, { emoji: '❄️', kind: 'snow-3' }],
  7: [{ emoji: '🏮', kind: 'lantern' }, { emoji: '🏮', kind: 'lantern-2' }, { emoji: '🐈‍⬛', kind: 'cat' }],
  8: [{ emoji: '🐉', kind: 'dragon' }, { emoji: '🔥', kind: 'ember' }, { emoji: '🔥', kind: 'ember-2' }, { emoji: '🔥', kind: 'ember-3' }],
  9: [{ emoji: '🐬', kind: 'fish' }, { emoji: '🕊️', kind: 'flyer' }, { emoji: '✨', kind: 'spark' }],
  10: [{ emoji: '🌟', kind: 'spark' }, { emoji: '✨', kind: 'spark-2' }, { emoji: '🦉', kind: 'flyer' }]
};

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
      {world === 3 || world === 9 ? <span className='kmg-river' /> : null}
      {world !== 4 && world !== 8 ? <span className='kmg-shooting-star' /> : null}
      {(CRITTERS[world] ?? []).map((critter) => <span key={critter.kind} className={`kmg-critter kmg-critter-${critter.kind}`}>{critter.emoji}</span>)}
      {Array.from({ length: FIREFLIES }, (_, index) => <span key={`f${index}`} className={`kmg-fly kmg-fly-${index + 1}`} />)}
    </div>
  );
}
