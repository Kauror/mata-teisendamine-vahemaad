import { describe, expect, it } from 'vitest';
import { childSeatOfPath, PUNKTID_API, PUNKTID_PAGES } from '@/lib/punktid/api';

describe('Punktid paths', () => {
  it('knows a child Punktid page by its path', () => {
    expect(childSeatOfPath('/kiur/punktid')).toBe('kiur');
    expect(childSeatOfPath('/kirsi/punktid/pk_1')).toBe('kirsi');
    expect(childSeatOfPath('/kiur')).toBeNull();
    expect(childSeatOfPath('/vanem/punktid')).toBeNull();
    expect(childSeatOfPath('/kiur/punktidx')).toBeNull();
  });

  it('sends a child to their own pages and API, a parent to the parent area', () => {
    expect(PUNKTID_PAGES.dashboard('kiur', 'child')).toBe('/kiur/punktid');
    expect(PUNKTID_PAGES.game('pk_1', 'kirsi', 'child')).toBe('/kirsi/punktid/pk_1');
    expect(PUNKTID_PAGES.dashboard('kaur', 'parent')).toBe('/vanem/punktid?seat=kaur');
    expect(PUNKTID_PAGES.dashboard('kiur', 'parent')).toBe('/vanem/punktid?seat=kiur');
    expect(PUNKTID_API.dashboard('kiur', 'child')).toBe('/api/punktid?seat=kiur');
    expect(PUNKTID_API.move('kaur', 'pk_1', 'parent')).toBe('/api/parent/punktid/games/pk_1/moves?seat=kaur');
  });
});
