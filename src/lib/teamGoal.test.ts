import { beforeEach, describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { DEFAULT_TEAM_GOAL, ensureTeamGoalAwarded, getTeamGoal, setTeamGoalSettings } from '@/lib/teamGoal';
import { pointsRules } from '@/lib/server/pointsRules';

function day(date: string, kiurCount: number, kirsiCount: number) {
  const winner = kiurCount === kirsiCount ? 'tie' : kiurCount > kirsiCount ? 'kiur' : 'kirsi';
  db.prepare(`
    INSERT INTO daily_leaderboard (date, kiurCount, kirsiCount, winner, updatedAt) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET kiurCount = excluded.kiurCount, kirsiCount = excluded.kirsiCount, winner = excluded.winner
  `).run(date, kiurCount, kirsiCount, winner, `${date}T12:00:00.000Z`);
}

function teamStars(learner: string) {
  return (db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM point_ledger WHERE learner = ? AND source = 'team_goal'").get(learner) as { total: number }).total;
}

beforeEach(() => {
  db.exec("DELETE FROM daily_leaderboard; DELETE FROM team_goal_awards; DELETE FROM point_ledger; DELETE FROM parent_settings WHERE key = 'team_goal';");
  // A row outside the tested weeks keeps the leaderboard's empty-table backfill away.
  day('2026-01-05', 0, 0);
});

describe('sibling team goal', () => {
  it('counts the Monday–Sunday week from the daily cup and is not reached alone', () => {
    day('2026-12-14', 12, 2); // Monday
    day('2026-12-16', 6, 2);
    day('2026-12-20', 1, 0); // Sunday
    day('2026-12-21', 9, 9); // next Monday, not this week
    const goal = getTeamGoal('2026-12-17');
    expect(goal).toMatchObject({ weekStart: '2026-12-14', weekEnd: '2026-12-20', weekRange: '14.12–20.12', counts: { kiur: 19, kirsi: 4 }, total: 23, target: 20, minEach: 5, holiday: null, doubled: false, reached: false, awarded: false });
    // 23 together, but Kirsi has 4 of her 5.
    ensureTeamGoalAwarded('2026-12-17');
    expect(teamStars('kiur')).toBe(0);
  });

  it('pays both children once when reached', () => {
    day('2026-12-15', 10, 5);
    day('2026-12-16', 3, 2);
    ensureTeamGoalAwarded('2026-12-17');
    ensureTeamGoalAwarded('2026-12-17');
    expect(teamStars('kiur')).toBe(DEFAULT_TEAM_GOAL.rewardStars);
    expect(teamStars('kirsi')).toBe(DEFAULT_TEAM_GOAL.rewardStars);
    expect(getTeamGoal('2026-12-17')).toMatchObject({ reached: true, awarded: true, rewardStars: 2 });
    // More exercises later in the week pay nothing more.
    day('2026-12-18', 20, 20);
    ensureTeamGoalAwarded('2026-12-18');
    expect(teamStars('kirsi')).toBe(2);
  });

  it('pays a goal reached late on Sunday on Monday', () => {
    day('2026-12-13', 10, 10); // Sunday of the week 7.–13.12
    ensureTeamGoalAwarded('2026-12-14');
    expect(teamStars('kiur')).toBe(2);
  });

  it('pays double in a school-holiday week and names the break', () => {
    day('2026-12-22', 10, 10);
    const before = getTeamGoal('2026-12-22');
    expect(before.holiday?.name).toBe('Jõuluvaheaeg');
    expect(before.rewardStars).toBe(4);
    expect(before.doubled).toBe(true);
    ensureTeamGoalAwarded('2026-12-22');
    expect(teamStars('kirsi')).toBe(4);
  });

  it('follows the parent settings and can be switched off', () => {
    setTeamGoalSettings({ target: 10, minEach: 2, rewardStars: 1.5, holidayDouble: false });
    day('2026-12-22', 8, 2);
    expect(getTeamGoal('2026-12-22')).toMatchObject({ target: 10, minEach: 2, rewardStars: 1.5, doubled: false, reached: true });
    setTeamGoalSettings({ enabled: false });
    ensureTeamGoalAwarded('2026-12-22');
    expect(teamStars('kiur')).toBe(0);
    expect(pointsRules('2026-12-22').map((section) => section.id)).not.toContain('koos');
  });

  it('rejects a minimum larger than half the goal and numbers out of range', () => {
    expect(() => setTeamGoalSettings({ target: 10, minEach: 6 })).toThrow('pool');
    expect(() => setTeamGoalSettings({ target: 1 })).toThrow();
    expect(() => setTeamGoalSettings({ rewardStars: -1 })).toThrow();
  });

  it('explains itself in the star rules', () => {
    const section = pointsRules('2026-12-17').find((entry) => entry.id === 'koos');
    expect(section?.lines).toEqual([
      'Kui Kiur ja Kirsi teevad nädalas (E–P) koos 20 harjutust, kumbki vähemalt 5: mõlemale +2 ⭐.',
      'Koolivaheaja nädalal on auhind topelt: mõlemale +4 ⭐.'
    ]);
  });
});
