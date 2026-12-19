import { describe, expect, it } from 'vitest';
import { computeRunway, runwayNotice, runwayNoticeDue, runwaySummary, type RunwayInput } from '@/lib/contentRunway';

const TODAY = '2026-12-19';

function input(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    learner: 'kiur',
    setId: 'korrutusmang',
    label: 'Korrutusmäng',
    emoji: '🏰',
    itemKind: 'level',
    itemIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
    firstDone: new Map(),
    activeDates: [],
    ...overrides
  };
}

const done = (entries: Array<[string, string | null]>) => new Map(entries);

describe('computeRunway', () => {
  it('counts total, done and remaining, ignoring done ids that are no longer in the set', () => {
    const runway = computeRunway(input({ firstDone: done([['a', '2026-12-01'], ['gone', '2026-12-02']]), activeDates: ['2026-12-01'] }), TODAY);
    expect(runway).toMatchObject({ total: 10, done: 1, remaining: 9 });
  });

  it('pace is new items per day practised in the last 14 days, and estimates days left', () => {
    // 4 new items over 2 active days (one more day only repeated) = 4/3 per day.
    const runway = computeRunway(input({
      firstDone: done([['a', '2026-12-17'], ['b', '2026-12-17'], ['c', '2026-12-18'], ['d', '2026-12-18'], ['e', '2026-11-01']]),
      activeDates: ['2026-12-17', '2026-12-18', '2026-12-19']
    }), TODAY);
    expect(runway.pace).toBeCloseTo(4 / 3);
    expect(runway.daysLeft).toBeCloseTo(5 / (4 / 3));
    expect(runway.status).toBe('ok');
  });

  it('is low when the estimate is 2 days or less', () => {
    const firstDone = done(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => [id, '2026-12-18'] as [string, string]));
    const runway = computeRunway(input({ firstDone, activeDates: ['2026-12-18'] }), TODAY);
    expect(runway).toMatchObject({ remaining: 2, pace: 8, status: 'low' });
    expect(runway.daysLeft).toBeCloseTo(0.25);
  });

  it('gives no estimate without new items in the window, but still warns on the last block', () => {
    const blocks = [{ id: 'w1', itemIds: ['a', 'b', 'c', 'd', 'e'] }, { id: 'w2', itemIds: ['f', 'g', 'h', 'i', 'j'] }];
    const firstDone = done(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => [id, '2026-10-01'] as [string, string]));
    const runway = computeRunway(input({ firstDone, activeDates: ['2026-10-01'], blocks }), TODAY);
    expect(runway).toMatchObject({ pace: null, daysLeft: null, blocksTotal: 2, remainingBlocks: 1, status: 'low' });
  });

  it('is ok with two blocks and a long runway', () => {
    const blocks = [{ id: 'w1', itemIds: ['a', 'b', 'c', 'd', 'e'] }, { id: 'w2', itemIds: ['f', 'g', 'h', 'i', 'j'] }, { id: 'w3', itemIds: ['k'] }];
    const runway = computeRunway(input({ itemIds: [...'abcdefghijk'], firstDone: done([['a', '2026-12-10']]), activeDates: ['2026-12-10', '2026-12-11', '2026-12-12'], blocks }), TODAY);
    expect(runway).toMatchObject({ remainingBlocks: 3, status: 'ok' });
  });

  it('is empty when everything is done', () => {
    const firstDone = done(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id) => [id, null] as [string, null]));
    expect(computeRunway(input({ firstDone }), TODAY)).toMatchObject({ remaining: 0, status: 'empty', daysLeft: null });
  });

  it('never warns for a set the child has not started, or one with no content', () => {
    const blocks = [{ id: 'u1', itemIds: ['a'] }];
    expect(computeRunway(input({ itemIds: ['a'], itemKind: 'unit', blocks }), TODAY).status).toBe('ok');
    expect(computeRunway(input({ itemIds: [] }), TODAY).status).toBe('ok');
  });

  it('a started set with one unit left is low', () => {
    const blocks = [{ id: 'u1', itemIds: ['u1'] }, { id: 'u2', itemIds: ['u2'] }];
    const runway = computeRunway(input({ itemKind: 'unit', itemIds: ['u1', 'u2'], blocks, firstDone: done([['u1', '2026-11-20']]) }), TODAY);
    expect(runway).toMatchObject({ remaining: 1, remainingBlocks: 1, status: 'low' });
  });
});

describe('runwayNoticeDue', () => {
  const low = computeRunway(input({ firstDone: done(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => [id, '2026-12-18'] as [string, string])), activeDates: ['2026-12-18'] }), TODAY);
  const empty = computeRunway(input({ firstDone: done([...'abcdefghij'].map((id) => [id, '2026-12-18'] as [string, string])) }), TODAY);
  const ok = computeRunway(input(), TODAY);

  it('sends low once, then empty once', () => {
    expect(runwayNoticeDue(null, low)).toBe(true);
    expect(runwayNoticeDue({ status: 'low', contentTotal: 10 }, low)).toBe(false);
    expect(runwayNoticeDue({ status: 'low', contentTotal: 10 }, empty)).toBe(true);
    expect(runwayNoticeDue({ status: 'empty', contentTotal: 10 }, empty)).toBe(false);
    expect(runwayNoticeDue({ status: 'empty', contentTotal: 10 }, low)).toBe(false);
  });

  it('starts over when content is added', () => {
    expect(runwayNoticeDue({ status: 'empty', contentTotal: 8 }, low)).toBe(true);
  });

  it('never sends for ok', () => {
    expect(runwayNoticeDue(null, ok)).toBe(false);
  });
});

describe('runway texts', () => {
  it('summarises a low set with the last world and the estimate, in Estonian agreement', () => {
    const blocks = [{ id: 'w1', itemIds: ['a', 'b', 'c', 'd', 'e'] }, { id: 'w2', itemIds: ['f', 'g', 'h', 'i', 'j'] }];
    const firstDone = done(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => [id, '2026-12-18'] as [string, string]));
    const runway = computeRunway(input({ firstDone, activeDates: ['2026-12-18', '2026-12-19'], blocks }), TODAY);
    expect(runwaySummary(runway)).toBe('jäänud 1 tase (viimane maailm), ~1 päev praeguses tempos');
    expect(runwayNotice(runway)).toEqual({
      title: 'Kiur: Korrutusmäng – sisu hakkab otsa saama 🏰',
      body: 'Jäänud 1 tase (viimane maailm), ~1 päev praeguses tempos. Palu uusi juurde teha.',
      url: '/vanem',
      tag: 'runway-kiur-korrutusmang'
    });
  });

  it('uses the partitive after other counts and leaves out the world for units', () => {
    const firstDone = done([['q1', '2026-12-18']]);
    const reading = computeRunway(input({ itemKind: 'reading-question', itemIds: ['q1', 'q2', 'q3'], firstDone, activeDates: ['2026-12-18'] }), TODAY);
    expect(runwaySummary(reading)).toBe('jäänud 2 küsimust, ~2 päeva praeguses tempos');
    const units = computeRunway(input({ learner: 'kirsi', itemKind: 'unit', itemIds: ['u1', 'u2'], blocks: [{ id: 'u1', itemIds: ['u1'] }, { id: 'u2', itemIds: ['u2'] }], firstDone: done([['u1', null]]) }), TODAY);
    expect(runwaySummary(units)).toBe('jäänud 1 õppetükk');
  });

  it('says when everything is done', () => {
    const runway = computeRunway(input({ setId: 'tekst', label: 'Tekstülesanded', itemKind: 'problem', itemIds: ['t1', 't2'], firstDone: done([['t1', null], ['t2', null]]) }), TODAY);
    expect(runwayNotice(runway).title).toBe('Kiur: Tekstülesanded – sisu on otsas 🏰');
    expect(runwayNotice(runway).body).toBe('Kõik 2 ülesannet on tehtud. Palu uusi juurde teha.');
  });
});
