import { describe, expect, it } from 'vitest';
import { FIRST_VISIT_RESERVE_PX, parseReserve, reserveScript, reserveStorageKey } from '@/lib/reservedHeight';

// Runs the inline script the way the browser does while parsing the page: its
// parent is the reserved box, localStorage holds the last settled height.
function runScript(stored: string | null, { throwOnStorage = false } = {}) {
  const parent = { style: { minHeight: '' } };
  const key = reserveStorageKey('kiur');
  const localStorage = {
    getItem(name: string) {
      if (throwOnStorage) throw new Error('blocked');
      return name === key ? stored : null;
    }
  };
  const document = { currentScript: { parentNode: parent } };
  new Function('document', 'localStorage', reserveScript(key))(document, localStorage);
  return parent.style.minHeight;
}

describe('the space above the exercise grid is held from the first paint (audit 4.12 #19)', () => {
  it('reserves the remembered height before any React code runs', () => {
    expect(runScript('512')).toBe('512px');
    expect(runScript('512.6')).toBe('513px');
  });

  it('reserves a default on a first visit, before any height is stored (speed audit 19.12)', () => {
    expect(runScript(null)).toBe(`${FIRST_VISIT_RESERVE_PX}px`);
    expect(runScript('')).toBe(`${FIRST_VISIT_RESERVE_PX}px`);
  });

  it('reserves nothing for a garbage value or blocked storage', () => {
    expect(runScript('abc')).toBe('');
    expect(runScript('-5')).toBe('');
    expect(runScript('99999')).toBe('');
    expect(runScript('512', { throwOnStorage: true })).toBe('');
  });

  it('the script and the client agree on what a stored value means', () => {
    for (const raw of [null, '', '0', '1', '512', '512.4', '4000', '4001', 'NaN', 'Infinity', '-1', ' 300 ']) {
      const client = parseReserve(raw);
      expect(runScript(raw)).toBe(client === null ? '' : `${client}px`);
    }
  });

  it('keeps each child separately', () => {
    expect(reserveStorageKey('kiur')).not.toBe(reserveStorageKey('kirsi'));
  });
});
