import { beforeEach, describe, expect, it, vi } from 'vitest';
import db from '@/lib/db';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { KM_WORLDS } from '@/lib/korrutusmang/worlds';
import { updateChildLearningExerciseStatus } from '@/lib/learningExercises';

const { queuePush } = vi.hoisted(() => ({ queuePush: vi.fn() }));
vi.mock('@/lib/server/push/send', async (original) => ({ ...(await original<typeof import('@/lib/server/push/send')>()), queuePush }));
const { checkContentRunway, contentRunways, contentRunwaySummary, runDailyContentRunway } = await import('@/lib/server/contentRunway');

// The server side of "content running out": what it reads from the stored
// progress, and that each warning reaches the parent's devices only once.

const LEVELS = KM_WORLDS.flatMap((world) => world.levels.map((level) => level.id));
const LAST_WORLD = KM_WORLDS[KM_WORLDS.length - 1];

function crown(learner: 'kiur' | 'kirsi', levelId: string, playDate: string) {
  db.prepare(`
    INSERT INTO korrutusmang_progress (learner, levelId, bestCrowns, plays, updatedAt) VALUES (?, ?, 2, 1, ?)
    ON CONFLICT(learner, levelId) DO UPDATE SET bestCrowns = 2
  `).run(learner, levelId, `${playDate}T10:00:00.000Z`);
  db.prepare(`
    INSERT INTO korrutusmang_rounds (clientRoundId, learner, levelId, seed, generatorVersion, completedAt, playDate, total, firstTryCorrect, wrong, finished, crowns, answersJson)
    VALUES (?, ?, ?, 1, 'km-2026-12-d', ?, ?, 8, 8, 0, 1, 2, '{}')
  `).run(`${learner}-${levelId}-${playDate}`, learner, levelId, `${playDate}T10:00:00.000Z`, playDate);
}

beforeEach(() => {
  db.exec("DELETE FROM korrutusmang_progress; DELETE FROM korrutusmang_rounds; DELETE FROM content_runway_notices; DELETE FROM parent_settings WHERE key = 'content_runway_last';");
  updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kiur', 'rotation');
  updateChildLearningExerciseStatus(KORRUTUSMANG_EXERCISE_ID, 'kirsi', 'hidden');
  queuePush.mockClear();
  delete process.env.PUSH_NOTIFICATIONS;
});

describe('content runway reader', () => {
  it('reads Korrutusmäng levels by world and leaves out a child whose game is switched off', () => {
    crown('kiur', LEVELS[0], '2026-12-18');
    const [km] = contentRunways('kiur', '2026-12-19').filter((runway) => runway.setId === 'korrutusmang');
    expect(km).toMatchObject({ total: LEVELS.length, done: 1, blocksTotal: KM_WORLDS.length, remainingBlocks: KM_WORLDS.length, pace: 1, status: 'ok' });
    expect(contentRunways('kirsi', '2026-12-19').some((runway) => runway.setId === 'korrutusmang')).toBe(false);
  });

  it('is low in the last world and lists it for the parent', () => {
    for (const level of LEVELS.filter((id) => !LAST_WORLD.levels.some((l) => l.id === id))) crown('kiur', level, '2026-11-01');
    const summary = contentRunwaySummary('2026-12-19');
    expect(summary.runways).toEqual([expect.objectContaining({ learner: 'kiur', setId: 'korrutusmang', status: 'low', remainingBlocks: 1, remaining: LAST_WORLD.levels.length, daysLeft: null })]);
  });
});

describe('content runway notices', () => {
  it('warns once for low, then once for empty', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    for (const level of LEVELS.slice(0, -1)) crown('kiur', level, '2026-12-18');
    expect(checkContentRunway('kiur', now).map((runway) => runway.status)).toEqual(['low']);
    expect(queuePush).toHaveBeenCalledTimes(1);
    expect(queuePush.mock.calls[0][0]).toBe('parent');
    expect(queuePush.mock.calls[0][1]).toMatchObject({ title: 'Kiur: Korrutusmäng – sisu hakkab otsa saama 🏰', url: '/vanem' });
    expect(checkContentRunway('kiur', now)).toEqual([]);

    crown('kiur', LEVELS[LEVELS.length - 1], '2026-12-19');
    expect(checkContentRunway('kiur', now).map((runway) => runway.status)).toEqual(['empty']);
    expect(checkContentRunway('kiur', now)).toEqual([]);
    expect(queuePush).toHaveBeenCalledTimes(2);
  });

  it('starts over when the set changes size (new content)', () => {
    for (const level of LEVELS.slice(0, -1)) crown('kiur', level, '2026-12-18');
    db.prepare("INSERT INTO content_runway_notices (learner, setId, status, contentTotal, sentAt) VALUES ('kiur', 'korrutusmang', 'empty', ?, '2026-12-01T00:00:00Z')").run(LEVELS.length - 5);
    expect(checkContentRunway('kiur', new Date('2026-12-19T12:00:00Z')).map((runway) => runway.status)).toEqual(['low']);
  });

  it('sends and records nothing with PUSH_NOTIFICATIONS=off', () => {
    process.env.PUSH_NOTIFICATIONS = 'off';
    for (const level of LEVELS.slice(0, -1)) crown('kiur', level, '2026-12-18');
    expect(checkContentRunway('kiur', new Date('2026-12-19T12:00:00Z'))).toEqual([]);
    expect(queuePush).not.toHaveBeenCalled();
    expect(db.prepare('SELECT COUNT(*) AS n FROM content_runway_notices').get()).toEqual({ n: 0 });
  });

  it('runs the daily check once per Tallinn day', () => {
    for (const level of LEVELS.slice(0, -1)) crown('kiur', level, '2026-12-18');
    expect(runDailyContentRunway(new Date('2026-12-19T08:00:00Z'))?.length).toBe(1);
    expect(runDailyContentRunway(new Date('2026-12-19T20:00:00Z'))).toBeNull();
    expect(runDailyContentRunway(new Date('2026-12-20T08:00:00Z'))).toEqual([]);
  });
});
