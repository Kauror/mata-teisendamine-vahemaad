import { describe, expect, it } from 'vitest';
import { prefersStoredCatalogue } from '@/lib/exerciseGridSource';

describe('prefersStoredCatalogue (audit 4.12 #15)', () => {
  it("keeps the server's list online on the day it was rendered", () => {
    expect(prefersStoredCatalogue({ online: true, renderedDate: '2026-12-04', today: '2026-12-04' })).toBe(false);
  });

  it('falls back to the stored catalogue offline', () => {
    expect(prefersStoredCatalogue({ online: false, renderedDate: '2026-12-04', today: '2026-12-04' })).toBe(true);
  });

  it('recomputes from the stored catalogue when the document is from another day', () => {
    expect(prefersStoredCatalogue({ online: true, renderedDate: '2026-12-03', today: '2026-12-04' })).toBe(true);
    // A document cached before the render date was carried.
    expect(prefersStoredCatalogue({ online: true, renderedDate: undefined, today: '2026-12-04' })).toBe(true);
  });
});
