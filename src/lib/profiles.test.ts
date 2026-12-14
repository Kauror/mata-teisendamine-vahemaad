import { describe, expect, it } from 'vitest';
import { CHILD_PROFILES, PARENT_IDS, PARENT_PROFILES } from '@/lib/profiles';
import { learnerName } from '@/lib/tasks';
import { learnerAccent, learnerGenitive } from '@/app/components/parent/format';

// The table replaces the per-file ternaries; these are the values they gave.
describe('profiles', () => {
  it('names, colours and pages per child', () => {
    expect(CHILD_PROFILES.kiur).toEqual({ name: 'Kiur', genitive: 'Kiuri', allative: 'Kiurile', ablative: 'Kiurilt', adessive: 'Kiuril', accent: 'blue', home: '/kiur', store: '/kiur/pood', album: '/kiur/album', sibling: 'kirsi' });
    expect(CHILD_PROFILES.kirsi).toEqual({ name: 'Kirsi', genitive: 'Kirsi', allative: 'Kirsile', ablative: 'Kirsilt', adessive: 'Kirsil', accent: 'pink', home: '/kirsi', store: '/kirsi/pood', album: '/kirsi/album', sibling: 'kiur' });
    expect([learnerName('kiur'), learnerName('kirsi'), learnerGenitive('kiur'), learnerAccent('kirsi')]).toEqual(['Kiur', 'Kirsi', 'Kiuri', 'pink']);
  });

  it('the parents, in the order the play links show them', () => {
    expect(PARENT_IDS).toEqual(['kairi', 'kaur']);
    expect(PARENT_IDS.map((id) => PARENT_PROFILES[id].essive)).toEqual(['Kairina', 'Kaurina']);
  });
});
