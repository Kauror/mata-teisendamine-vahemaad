import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DATA_VERSION, ESTONIA_DATA_VERSION, SEAS_DATA_VERSION, TERRAIN_VERSION } from '@/content/kaardimang/regions';

// The Kaardimäng files in public/kaardimang/ are served under their version
// (maps/<DATA_VERSION>/…), so a phone or proxy may keep them as they were.
// Changing one in place (the South Pole circle in antarctica.json, 18.10) left
// the version naming files it no longer described (audit 4.12). These
// fingerprints are frozen per version: a changed file fails here until its
// version is raised and the new fingerprint added.
const FROZEN: Record<string, string> = {
  'maps/2026-10-18.1': '9415c4f1ed6ffb914624e2a3e8ea5fe66a7aaa37e593a30d6c057636502a4639',
  'eesti/2026-10-23.1': 'ac226d6cfc29f80c6b41a8c5d5d425ff54b9d31a0d9834b440c7ea5a7cd97959',
  'seas/2026-10-23.1': 'b7f04c4fa7f6518ab22f8e9aead53d5d8178a37973ca3cd4467aa1a5459dc14e',
  'terrain/2026-11-28.1': 'c14136ea1d440c4951ee0caeca10bbbe87009be9f05adf91c580965100f076cf'
};

const ROOT = path.join(process.cwd(), 'public', 'kaardimang');

function fingerprint(dir: string): string {
  const hash = createHash('sha256');
  for (const name of readdirSync(path.join(ROOT, dir)).sort()) {
    const bytes = readFileSync(path.join(ROOT, dir, name));
    // Text files are hashed without carriage returns: a Windows checkout may add them.
    const content = name.endsWith('.json') ? Buffer.from(bytes.toString('utf8').replace(/\r/g, ''), 'utf8') : bytes;
    hash.update(`${name}\0${content.length}\0`).update(content);
  }
  return hash.digest('hex');
}

describe('Kaardimäng map data versions', () => {
  it('serves exactly one version of each kind of file', () => {
    expect(readdirSync(path.join(ROOT, 'maps'))).toEqual([DATA_VERSION]);
    expect(readdirSync(path.join(ROOT, 'eesti'))).toEqual([ESTONIA_DATA_VERSION]);
    expect(readdirSync(path.join(ROOT, 'seas'))).toEqual([SEAS_DATA_VERSION]);
    expect(readdirSync(path.join(ROOT, 'terrain'))).toEqual([TERRAIN_VERSION]);
  });

  it('every world map file names the version it is served under', () => {
    for (const name of readdirSync(path.join(ROOT, 'maps', DATA_VERSION))) {
      const data = JSON.parse(readFileSync(path.join(ROOT, 'maps', DATA_VERSION, name), 'utf8')) as { version: string };
      expect(data.version, name).toBe(DATA_VERSION);
    }
  });

  it('never changes a published version\'s files in place', () => {
    for (const dir of [`maps/${DATA_VERSION}`, `eesti/${ESTONIA_DATA_VERSION}`, `seas/${SEAS_DATA_VERSION}`, `terrain/${TERRAIN_VERSION}`]) {
      expect(FROZEN[dir], `${dir}: a new version needs its fingerprint here`).toBeDefined();
      expect(fingerprint(dir), dir).toBe(FROZEN[dir]);
    }
  });
});
