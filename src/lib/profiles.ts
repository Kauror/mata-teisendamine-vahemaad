// Who is who: the children's and the parents' names, colours and pages, in
// one table (audit 4.12 P3: the same ternaries were in a dozen files).
// Client-safe — no database.

export type ChildId = 'kiur' | 'kirsi';
export type ParentId = 'kairi' | 'kaur';

export const CHILD_PROFILES: Readonly<Record<ChildId, {
  name: string;
  // "Kiuri tähti", "Kirsi tähti": the possessor in the genitive.
  genitive: string;
  accent: 'blue' | 'pink';
  home: `/${ChildId}`;
  store: `/${ChildId}/pood`;
  album: `/${ChildId}/album`;
  sibling: ChildId;
}>> = {
  kiur: { name: 'Kiur', genitive: 'Kiuri', accent: 'blue', home: '/kiur', store: '/kiur/pood', album: '/kiur/album', sibling: 'kirsi' },
  kirsi: { name: 'Kirsi', genitive: 'Kirsi', accent: 'pink', home: '/kirsi', store: '/kirsi/pood', album: '/kirsi/album', sibling: 'kiur' }
};

export const PARENT_PROFILES: Readonly<Record<ParentId, {
  name: string;
  // "Mängi Kairina": as whom a parent plays (essive).
  essive: string;
}>> = {
  kairi: { name: 'Kairi', essive: 'Kairina' },
  kaur: { name: 'Kaur', essive: 'Kaurina' }
};

export const PARENT_IDS = Object.keys(PARENT_PROFILES) as ParentId[];
