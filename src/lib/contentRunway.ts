import { addAppDays } from '@/lib/appDate';
import { dayWord, levelWord, questionWord, readingQuestionWord, unitWord, worldWord } from '@/lib/history';
import { CHILD_PROFILES, type ChildId } from '@/lib/profiles';

// "Content running out" (Kaur 19.12): the parent wants to hear IN ADVANCE when
// a child is about to finish a set of hand-made content, so new content can be
// built in time. Pure (no database): the server reader
// (lib/server/contentRunway.ts) gathers the facts, this decides.
//
// Only finite sets count. Generated content (Kiur's and Kirsi's math, the
// Nuputamine puzzles, Korrutusmäng questions inside a level) never runs out
// and is not tracked. A set is a list of items (a Korrutusmäng level, an
// English or textbook unit, a reading question or a text problem), optionally
// grouped in blocks (Korrutusmäng worlds; a unit is its own block).
//
//   pace      = new items first finished per day the child practised this
//               set, over the last RUNWAY_WINDOW_DAYS days;
//   daysLeft  = remaining / pace (no estimate without new items in the window);
//   'low'     = daysLeft <= RUNWAY_LOW_DAYS, or at most one block left;
//   'empty'   = every item is done.
// A set the child never started never warns: nothing is running out yet.

export const RUNWAY_WINDOW_DAYS = 14;
export const RUNWAY_LOW_DAYS = 2;

export type RunwayStatus = 'ok' | 'low' | 'empty';
export type RunwayItemKind = 'level' | 'unit' | 'reading-question' | 'problem';

export type RunwayBlock = { id: string; itemIds: readonly string[] };

export type RunwayInput = {
  learner: ChildId;
  setId: string;
  // What the parent reads: "Korrutusmäng", "Loe ja vasta", a course title.
  label: string;
  emoji: string;
  itemKind: RunwayItemKind;
  itemIds: readonly string[];
  // The date (YYYY-MM-DD, Tallinn) each item was first finished; null when it
  // is done but the date is unknown. Ids no longer in itemIds are ignored.
  firstDone: ReadonlyMap<string, string | null>;
  // Days the child practised this set (any round, new or repeated).
  activeDates: readonly string[];
  blocks?: readonly RunwayBlock[];
};

export type Runway = {
  learner: ChildId;
  setId: string;
  label: string;
  emoji: string;
  itemKind: RunwayItemKind;
  total: number;
  done: number;
  remaining: number;
  blocksTotal: number | null;
  remainingBlocks: number | null;
  // New items per active day; null without activity in the window.
  pace: number | null;
  daysLeft: number | null;
  status: RunwayStatus;
};

export function computeRunway(input: RunwayInput, today: string): Runway {
  const ids = [...new Set(input.itemIds)];
  const doneIds = ids.filter((id) => input.firstDone.has(id));
  const doneSet = new Set(doneIds);
  const total = ids.length;
  const done = doneIds.length;
  const remaining = total - done;

  const from = addAppDays(today, -(RUNWAY_WINDOW_DAYS - 1));
  const inWindow = (date: string | null | undefined): date is string => Boolean(date) && (date as string) >= from && (date as string) <= today;
  const newDates = doneIds.map((id) => input.firstDone.get(id)).filter(inWindow);
  const activeDays = new Set([...input.activeDates.filter(inWindow), ...newDates]).size;
  const pace = activeDays > 0 ? newDates.length / activeDays : null;
  const daysLeft = pace && pace > 0 ? remaining / pace : null;

  const blocks = input.blocks?.filter((block) => block.itemIds.some((id) => ids.includes(id))) ?? null;
  const remainingBlocks = blocks ? blocks.filter((block) => block.itemIds.some((id) => ids.includes(id) && !doneSet.has(id))).length : null;
  const started = done > 0 || input.activeDates.length > 0;

  let status: RunwayStatus = 'ok';
  if (total > 0 && started) {
    if (remaining === 0) status = 'empty';
    else if (daysLeft !== null && daysLeft <= RUNWAY_LOW_DAYS) status = 'low';
    else if (remainingBlocks !== null && remainingBlocks <= 1) status = 'low';
  }

  return {
    learner: input.learner,
    setId: input.setId,
    label: input.label,
    emoji: input.emoji,
    itemKind: input.itemKind,
    total,
    done,
    remaining,
    blocksTotal: blocks ? blocks.length : null,
    remainingBlocks,
    pace,
    daysLeft,
    status
  };
}

/* ------------------------------------------------------------ notices */

// What was last sent for a child's set. contentTotal is the set's size then:
// when content is added (or removed) the size changes and the warnings start
// over, so the parent hears again when the new content runs low.
export type RunwayNoticeRecord = { status: Exclude<RunwayStatus, 'ok'>; contentTotal: number };

const RANK: Record<RunwayStatus, number> = { ok: 0, low: 1, empty: 2 };

// Each warning once per child + set + status: 'low', then 'empty'.
export function runwayNoticeDue(previous: RunwayNoticeRecord | null, runway: Runway): boolean {
  if (runway.status === 'ok') return false;
  if (!previous || previous.contentTotal !== runway.total) return true;
  return RANK[runway.status] > RANK[previous.status];
}

function itemCount(kind: RunwayItemKind, count: number) {
  const word = kind === 'level' ? levelWord(count)
    : kind === 'unit' ? unitWord(count)
      : kind === 'reading-question' ? readingQuestionWord(count)
        : questionWord(count);
  return `${count} ${word}`;
}

// Whole days, never "0 päeva" while something is left.
export function roundDays(daysLeft: number) {
  return Math.max(1, Math.round(daysLeft));
}

// "jäänud 5 taset (viimane maailm), ~2 päeva praeguses tempos"
export function runwaySummary(runway: Runway): string {
  if (runway.status === 'empty') return `kõik ${itemCount(runway.itemKind, runway.total)} on tehtud`;
  const parts = [`jäänud ${itemCount(runway.itemKind, runway.remaining)}`];
  // A unit is its own block, so its count says it already.
  if (runway.remainingBlocks !== null && runway.itemKind !== 'unit') {
    parts[0] += runway.remainingBlocks === 1 ? ' (viimane maailm)' : ` (${runway.remainingBlocks} ${worldWord(runway.remainingBlocks)})`;
  }
  if (runway.daysLeft !== null) {
    const days = roundDays(runway.daysLeft);
    parts.push(`~${days} ${dayWord(days)} praeguses tempos`);
  }
  return parts.join(', ');
}

function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function runwayNotice(runway: Runway) {
  const name = CHILD_PROFILES[runway.learner].name;
  // "– sisu …" keeps the verb singular whatever the label ("Tekstülesanded").
  const title = runway.status === 'empty'
    ? `${name}: ${runway.label} – sisu on otsas ${runway.emoji}`
    : `${name}: ${runway.label} – sisu hakkab otsa saama ${runway.emoji}`;
  return {
    title,
    body: `${capitalise(runwaySummary(runway))}. Palu uusi juurde teha.`,
    url: '/vanem',
    tag: `runway-${runway.learner}-${runway.setId}`
  };
}
