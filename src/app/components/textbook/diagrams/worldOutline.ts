import world from '@/app/components/textbook/diagrams/data/world_continent_paths.json';

// The shared Natural Earth land outlines (public domain, generalised; no
// country borders), 720 × 360 equirectangular: north up, the equator at
// y = 180. Imported at build time, never fetched. Units 15–21 draw them; this
// is the one place that reads the file (audit 4.12 P3: seven diagrams each
// imported it and worked out the same scale).
export type ContinentId = 'north-america' | 'south-america' | 'eurasia' | 'africa' | 'australia' | 'antarctica';

export const WORLD_WIDTH: number = world.viewBox[2];

export const CONTINENT_PATHS: Readonly<Record<ContinentId, string>> = world.paths;
// Pacific island outlines (New Zealand and others).
export const OCEANIA_ISLANDS_PATH: string = world.supplementaryPaths['oceania-islands'];
// Every continent, then the islands, in the file's order.
export const WORLD_LAND_PATHS: readonly string[] = [...Object.values(world.paths), ...Object.values(world.supplementaryPaths)];

// The scale that draws the 720-wide outlines `width` units wide.
export const worldScale = (width: number) => width / WORLD_WIDTH;
