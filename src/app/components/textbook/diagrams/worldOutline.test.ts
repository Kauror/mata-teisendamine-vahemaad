import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTINENT_PATHS, OCEANIA_ISLANDS_PATH, WORLD_LAND_PATHS, WORLD_WIDTH, worldScale } from '@/app/components/textbook/diagrams/worldOutline';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return sources(file);
    return /\.tsx?$/.test(name) && !name.includes('.test.') ? [file] : [];
  });
}

// Audit 4.12 P3: the world outline file and its scale were read in seven
// diagram files; worldOutline.ts is now the only reader.
describe('worldOutline', () => {
  it('gives the six continents, the islands and the 720-wide scale', () => {
    expect(WORLD_WIDTH).toBe(720);
    expect(worldScale(360)).toBe(0.5);
    expect(Object.keys(CONTINENT_PATHS).sort()).toEqual(['africa', 'antarctica', 'australia', 'eurasia', 'north-america', 'south-america']);
    expect(WORLD_LAND_PATHS).toEqual([...Object.values(CONTINENT_PATHS), OCEANIA_ISLANDS_PATH]);
  });

  it('is the only diagram source that imports the outline file', () => {
    const readers = sources(__dirname).filter((file) => readFileSync(file, 'utf8').includes("/data/world_continent_paths.json'"));
    expect(readers.map((file) => path.relative(__dirname, file).split(path.sep).join('/'))).toEqual(['worldOutline.ts']);
  });
});
