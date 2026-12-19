import type { ChildSource } from '@/lib/edupageTimetable';

// A child's EduPage source for a manual timetable sync
// (scripts/sync-school-timetable.ts), from the command line and what the
// automatic checks remember. Code review 5.12: a run without --kirsi-skip used
// to forget the remembered skip list and bring a skipped subject back.
//
// - skip: the flags when given; otherwise the remembered list; `skipNone`
//   clears it. Subjects are not class-bound, so the list survives a class change.
// - groups: the flags when given; otherwise the remembered groups, but only for
//   the same class (another class has other groups).
export function childSource(
  className: string,
  groups: ReadonlyArray<string>,
  skip: ReadonlyArray<string>,
  skipNone: boolean,
  remembered: ChildSource | undefined
): ChildSource {
  const sameClass = remembered?.className.trim().toLocaleLowerCase('et') === className.trim().toLocaleLowerCase('et');
  const keptGroups = groups.length > 0 ? [...groups] : sameClass ? [...(remembered?.groups ?? [])] : [];
  const keptSkip = skipNone ? [] : skip.length > 0 ? [...skip] : [...(remembered?.skip ?? [])];
  return { className, groups: keptGroups, skip: keptSkip };
}
