// The painted background of a world: sky, hills and the world's own trees and
// animals, placed by CSS (.kmg-deco-N). Purely decorative, so hidden from
// screen readers. Each world gets its own set when it is built.

const DECOR: Record<number, string[]> = {
  1: ['☁️', '🌳', '🍎', '🌲', '🍄', '🦔', '🌼', '🐿️', '🌳', '🍏', '🌲', '🦋']
};

export default function KmScene({ world, variant }: { world: number; variant: 'map' | 'play' }) {
  const items = DECOR[world] ?? DECOR[1];
  return (
    <div className='kmg-scene' data-world={world} data-variant={variant} aria-hidden='true'>
      <span className='kmg-scene-sun' />
      <span className='kmg-scene-hill kmg-scene-hill-back' />
      <span className='kmg-scene-hill kmg-scene-hill-front' />
      {items.map((emoji, index) => <span key={index} className={`kmg-deco kmg-deco-${index + 1}`}>{emoji}</span>)}
    </div>
  );
}
