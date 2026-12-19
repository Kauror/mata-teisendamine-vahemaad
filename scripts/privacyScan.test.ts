import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { candidates, findDenied, hashesFromEnv, isScanned, looksBinary, parseHashList, sha256 } from './privacyScan';

// Made-up identifiers only: the real deny-list is hashed in privacy-denylist.sha256.
const denied = new Set(['sammalsoo', 'sammalsoo.edupage.org', '7q', '7.q', 'mustika tänav', 'vana tamme kool'].map(sha256));

describe('the privacy scanner', () => {
  it('finds single words, any case, and dotted names', () => {
    expect(findDenied('Our school: SAMMALSOO.', denied)).toEqual([{ line: 1, value: 'sammalsoo' }]);
    expect(findDenied('see https://sammalsoo.edupage.org/timetable/', denied).map((f) => f.value))
      .toEqual(['sammalsoo', 'sammalsoo.edupage.org']);
  });

  it('finds short class codes as words and dotted, with their line', () => {
    expect(findDenied("first\n--child 7Q --other 2x\nclassName: '7q'", denied)).toEqual([{ line: 2, value: '7q' }, { line: 3, value: '7q' }]);
    expect(findDenied('klass 7.q', denied).map((f) => f.value)).toEqual(['7.q']);
  });

  it('finds two- and three-word names across punctuation and spacing', () => {
    expect(findDenied('Elab   Mustika\ttänaval? no; Mustika tänav 5', denied).map((f) => f.value)).toEqual(['mustika tänav']);
    expect(findDenied('// Vana Tamme Kool, 2026', denied).map((f) => f.value)).toEqual(['vana tamme kool']);
  });

  it('ignores a short token inside hex, base64 or minified runs, and inside longer words', () => {
    expect(findDenied('color: #7q7q7q; id=a7q', denied)).toEqual([]);
    expect(findDenied('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA+7q/AAAAAElFTkSuQmCC', denied)).toEqual([]);
    expect(findDenied('0x7q 17q 7qa', denied)).toEqual([]);
  });

  it('builds the candidates it hashes', () => {
    expect(candidates('A b.c D')).toEqual(['a', 'b', 'c', 'd', 'a b', 'b c', 'c d', 'a b c', 'b c d', 'b.c']);
  });

  it('reads the hash list and the PRIVACY_DENYLIST values', () => {
    expect(parseHashList(`# comment\n\n${sha256('x')}\r\n`)).toEqual(new Set([sha256('x')]));
    expect(() => parseHashList('sammalsoo')).toThrow(/not a SHA-256/);
    const extra = hashesFromEnv(' Sammalsoo , Mustika  Tänav ,,');
    expect(extra).toEqual(new Set([sha256('sammalsoo'), sha256('mustika tänav')]));
    expect(findDenied('mustika tänav', extra)).toHaveLength(1);
    expect(hashesFromEnv(undefined).size).toBe(0);
  });

  it('skips lockfiles, binaries and the hash list itself', () => {
    expect(isScanned('package-lock.json')).toBe(false);
    expect(isScanned('scripts/privacy-denylist.sha256')).toBe(false);
    expect(isScanned('public/icon.PNG')).toBe(false);
    expect(isScanned('docs/readme.md')).toBe(true);
    expect(looksBinary(Buffer.from([0x50, 0x00, 0x51]))).toBe(true);
    expect(looksBinary(Buffer.from('plain text'))).toBe(false);
  });

  it('has a well-formed committed hash list', () => {
    const list = parseHashList(fs.readFileSync(path.join(__dirname, 'privacy-denylist.sha256'), 'utf8'));
    expect(list.size).toBeGreaterThan(0);
  });
});
