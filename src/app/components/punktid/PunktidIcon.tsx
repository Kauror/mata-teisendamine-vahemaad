// The Punktid icon (KO picked it from the mockups, 19.12): a dark tile with a
// 3 × 3 grid of dots, Kiur's blue box in one corner and Kirsi's pink box in
// the other. Decorative wherever it sits next to the word or an aria-label.
const DOTS = [16, 32, 48].flatMap((y) => [16, 32, 48].map((x) => ({ x, y })));

export default function PunktidIcon({ size = 34, className }: { size?: number; className?: string }) {
  // Small icons get bigger dots so the grid still reads at 24 px.
  const radius = size <= 28 ? 5 : size <= 40 ? 4.5 : 3.8;
  return (
    <svg className={className} aria-hidden='true' focusable='false' viewBox='0 0 64 64' width={size} height={size}>
      <rect width='64' height='64' rx='16' fill='#1d2a52' />
      <rect x='16' y='16' width='16' height='16' fill='#3b82f6' />
      <rect x='32' y='32' width='16' height='16' fill='#ec4899' />
      <g fill='#ffffff'>
        {DOTS.map(({ x, y }) => <circle key={`${x}-${y}`} cx={x} cy={y} r={radius} />)}
      </g>
    </svg>
  );
}
