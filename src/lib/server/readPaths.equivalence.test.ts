import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import db, { closeDatabaseForTests, getDatabase, stmt } from '@/lib/db';
import { addAppDays, isoToAppDate, startOfAppWeek } from '@/lib/appDate';
import { learnerAttemptCounts } from '@/lib/achievements';
import { historyLearnerClause } from '@/lib/server/historyLearnerFilter';
import { attemptPasses, eligibleRewardAttempts, loadRewardPolicies, passingStudyDates } from '@/lib/server/rewards/passingDays';
import { ensureCurrentRewardPolicy, rewardPolicyByVersion } from '@/lib/server/rewards/policy';
import { createStoreItem, getParentStoreDashboard, purchaseStoreItem } from '@/lib/store';
import { manualPointAdjustment, type Learner } from '@/lib/tasks';
import { competitionHistory, createCompetition, endCompetitionNow } from '@/lib/server/kaardimang/competition';

vi.mock('@/lib/parentAuth', () => ({ hasParentSession: async () => true }));
const { parentKaardimangHandlers } = await import('@/lib/server/kaardimang/http');

// Review 10.12 PR 4: faster reads with identical results. Each old read is kept
// here verbatim as the reference and compared with the new one on random data.

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function wipe(sql: string) {
  db.pragma('foreign_keys = OFF');
  db.exec(sql);
  db.pragma('foreign_keys = ON');
}

/* ------------------------------------------------------------ E1 */

function oldAttemptCounts(learner: Learner, today: string) {
  const filter = historyLearnerClause(learner, 'a');
  const attempts = db.prepare(`SELECT a.createdAt FROM attempts a WHERE ${filter.sql}`).all(...filter.params) as Array<{ createdAt: string }>;
  const weekStart = startOfAppWeek(today);
  return {
    total: attempts.length,
    today: attempts.filter((attempt) => isoToAppDate(attempt.createdAt) === today).length,
    thisWeek: attempts.filter((attempt) => {
      const date = isoToAppDate(attempt.createdAt);
      return date !== null && date >= weekStart && date <= today;
    }).length
  };
}

describe('E1 achievement attempt counts', () => {
  it('equal the counts over every attempt', () => {
    wipe('DELETE FROM study_attempt_rewards; DELETE FROM attempts;');
    const random = rng(11);
    const insert = db.prepare(`
      INSERT INTO attempts (createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions, learner)
      VALUES (?, ?, 'Lihtne', 10, 5, 60, '[]', ?)
    `);
    const offsets = ['Z', '+02:00', '+03:00', '-05:00', '+14:00', '-12:00'];
    const learners = ['kiur', 'kirsi', null, 'someone'];
    const categories = ['Korrutamine', 'Arvutamine 10 piires', 'Segaülesanded', 'Teisendamine'];
    for (let index = 0; index < 600; index += 1) {
      const day = addAppDays('2026-10-01', Math.floor(random() * 50));
      const hour = String(Math.floor(random() * 24)).padStart(2, '0');
      const createdAt = random() < 0.02 ? 'not a date' : `${day}T${hour}:30:00.000${offsets[Math.floor(random() * offsets.length)]}`;
      insert.run(createdAt, categories[Math.floor(random() * categories.length)], learners[Math.floor(random() * learners.length)]);
    }
    for (const learner of ['kiur', 'kirsi'] as const) {
      for (let day = 0; day < 52; day += 3) {
        const today = addAppDays('2026-10-01', day);
        expect(learnerAttemptCounts(learner, today)).toEqual(oldAttemptCounts(learner, today));
      }
    }
  });
});

/* ------------------------------------------------------------ E2 */

// The per-attempt version from PR 2: every eligible attempt, attemptPasses each.
function oldPassingDates(learner: Learner) {
  const attempts = eligibleRewardAttempts(learner);
  const policies = loadRewardPolicies(attempts);
  const dates = new Set<string>();
  for (const attempt of attempts) {
    if (attemptPasses(attempt, policies.get(attempt.rewardPolicyVersion)!)) dates.add(attempt.completionDate);
  }
  return dates;
}

describe('E2 passing study days', () => {
  it('equal the per-attempt check, sprints and several policies included', () => {
    wipe('DELETE FROM study_attempt_rewards; DELETE FROM attempts;');
    const current = ensureCurrentRewardPolicy();
    const base = rewardPolicyByVersion(current.version)!;
    const variants = [
      current.version,
      ...[{ minimumScorePercent: 0.8, learningPointsEnabled: true }, { minimumScorePercent: 0.3, learningPointsEnabled: false }].map((learning, index) => {
        const version = `rp2-test-${index}`;
        db.prepare('INSERT OR IGNORE INTO reward_policy_versions (version, contentHash, policyJson, createdAt) VALUES (?, ?, ?, ?)')
          .run(version, version, JSON.stringify({ ...base, learning: { ...base.learning, ...learning } }), '2026-10-01T00:00:00.000Z');
        return version;
      })
    ];
    const random = rng(29);
    const insert = db.prepare(`
      INSERT INTO attempts (createdAt, category, difficulty, questionCount, score, elapsedSeconds, questions, learner, subject, topic,
        protocolVersion, rewardPolicyVersion, rewardSettlementStatus, completionDate, effectiveCompletedAt, exerciseId, runnerId, sprintQualified)
      VALUES (?, 'x', 'Lihtne', ?, ?, 60, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'math', ?)
    `);
    const statuses = ['eligible', 'eligible', 'eligible', 'needs_review', 'withheld'];
    for (let index = 0; index < 800; index += 1) {
      const date = addAppDays('2026-10-01', Math.floor(random() * 40));
      const questionCount = random() < 0.05 ? 0 : 1 + Math.floor(random() * 20);
      const score = Math.floor(random() * (questionCount + 1));
      const sprint = random() < 0.25;
      insert.run(
        `${date}T09:00:00.000Z`, questionCount, score, random() < 0.5 ? 'kiur' : 'kirsi',
        sprint ? 'inglise-keel' : (random() < 0.5 ? null : 'matemaatika'), sprint ? 'sprint' : 'arvutamine',
        random() < 0.1 ? 1 : 2, variants[Math.floor(random() * variants.length)], statuses[Math.floor(random() * statuses.length)],
        date, `${date}T09:00:00.000Z`, random() < 0.03 ? null : 'exercise',
        sprint ? (random() < 0.5 ? 1 : random() < 0.5 ? 0 : null) : null
      );
    }
    for (const learner of ['kiur', 'kirsi'] as const) {
      const expected = oldPassingDates(learner);
      expect(expected.size).toBeGreaterThan(0);
      expect(passingStudyDates(learner)).toEqual(expected);
    }
  });
});

/* ------------------------------------------------------------ E3 */

describe('E3 parent competition view', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-23T09:00:00.000Z'));
    wipe(`
      DELETE FROM kaardimang_points; DELETE FROM kaardimang_awards; DELETE FROM kaardimang_competitions; DELETE FROM kaardimang_notices;
      DELETE FROM kaardimang_rounds; DELETE FROM kaardimang_target_stats; DELETE FROM point_ledger;
    `);
  });
  afterEach(() => vi.useRealTimers());

  let round = 0;
  function points(competitionId: number, player: string, amount: number) {
    db.prepare(`
      INSERT INTO kaardimang_points (roundId, questionIndex, competitionId, player, targetKey, points, speedBonus, newlyLearned, createdAt)
      VALUES (?, 0, ?, ?, 't', ?, 1, 1, '2026-10-23T09:00:00.000Z')
    `).run(`r${++round}`, competitionId, player, amount);
  }

  it('shows stored results for finished competitions and live standings for the open one, as before', async () => {
    const first = createCompetition({ title: 'Baltikum', views: ['europe-baltics'], days: 3 });
    points(first.id, 'kiur', 5);
    points(first.id, 'kirsi', 8);
    endCompetitionNow(first.id);
    // Points written after the end must not show: the stored results stand.
    points(first.id, 'kiur', 50);
    const second = createCompetition({ title: 'Eesti', views: ['europe-baltics'], days: 5 });
    points(second.id, 'kiur', 3);

    const response = await parentKaardimangHandlers.competition.GET();
    const view = await response.json() as { active: Record<string, unknown> | null; history: Array<Record<string, unknown>> };
    const reference = competitionHistory();
    const strip = ({ id, title, views, startDate, endDate, rewards, status, standings }: Record<string, unknown>) => ({ id, title, views, startDate, endDate, rewards, status, standings });
    expect(strip(view.active!)).toEqual(strip(reference.find((item) => item.status === 'active')!));
    expect(view.history.map(strip)).toEqual(reference.filter((item) => item.status !== 'active').map(strip));
    expect(view.active!.countedLeftToday).toBeNull();
    expect((view.history[0].standings as Array<{ player: string; points: number }>).find((row) => row.player === 'kiur')!.points).toBe(6);
  });
});

/* ------------------------------------------------------------ E4 */

describe('E4 db.prepare through the statement cache', () => {
  it('returns the cached statement for the same SQL and a fresh one after the connection is replaced', () => {
    const sql = 'SELECT 1 AS one';
    const first = db.prepare(sql);
    expect(db.prepare(sql)).toBe(first);
    expect(stmt(sql)).toBe(first);
    expect(db.prepare(sql).get()).toEqual({ one: 1 });
    closeDatabaseForTests();
    getDatabase();
    const second = db.prepare(sql);
    expect(second).not.toBe(first);
    expect(second.get()).toEqual({ one: 1 });
  });
});

/* ------------------------------------------------------------ E5 */

function oldDailyUsed(itemId: number, date: string) {
  const rows = db.prepare('SELECT purchasedAt, metadataJson FROM store_purchases WHERE storeItemId = ?').all(itemId) as Array<{ purchasedAt: string; metadataJson: string | null }>;
  return rows.filter((row) => {
    if (row.metadataJson) {
      try {
        const metadata = JSON.parse(row.metadataJson) as { date?: unknown };
        if (typeof metadata.date === 'string') return metadata.date === date;
      } catch {
        // fall through
      }
    }
    return (isoToAppDate(row.purchasedAt) ?? '') === date;
  }).length;
}

describe('E5 store daily usage', () => {
  it('gives every daily item the same remaining count in one query', () => {
    wipe('DELETE FROM store_purchases; DELETE FROM store_item_hidden_dates; DELETE FROM store_items; DELETE FROM point_ledger;');
    manualPointAdjustment('kiur', 500, 'test');
    const ids = [3, 2, 5].map((limit, index) => Number(createStoreItem({ title: `Päev ${index}`, price: 1, visibility: 'both', stockType: 'daily_stock', dailyStockLimit: limit })));
    const other = Number(createStoreItem({ title: 'Alati', price: 1, visibility: 'both', stockType: 'unlimited' }));
    const random = rng(5);
    const days = ['2026-10-22', '2026-10-23', '2026-10-24'];
    const insert = db.prepare(`
      INSERT INTO store_purchases (storeItemId, learner, titleSnapshot, priceSnapshot, visibilitySnapshot, stockTypeSnapshot, purchasedAt, balanceAfterPurchase, metadataJson, ledgerEntryId)
      VALUES (?, 'kiur', 'x', 1, 'both', 'daily_stock', ?, 0, ?, 1)
    `);
    db.pragma('foreign_keys = OFF');
    for (let index = 0; index < 120; index += 1) {
      const day = days[Math.floor(random() * days.length)];
      const metadata = [JSON.stringify({ date: day }), null, '{bad json', JSON.stringify({ date: 5 }), JSON.stringify([day])][Math.floor(random() * 5)];
      insert.run([...ids, other][Math.floor(random() * 4)], `${day}T${String(Math.floor(random() * 24)).padStart(2, '0')}:00:00.000+02:00`, metadata);
    }
    db.pragma('foreign_keys = ON');
    for (const date of days) {
      const dashboard = getParentStoreDashboard(date);
      for (const id of ids) {
        const item = dashboard.items.find((row) => row.id === id)!;
        expect(item.dailyRemaining).toBe(Math.max(0, (item.dailyStockLimit ?? 0) - oldDailyUsed(id, date)));
      }
      expect(dashboard.items.find((row) => row.id === other)!.dailyRemaining).toBeNull();
    }
  });

  it('still refuses a daily item once today is used up', () => {
    wipe('DELETE FROM store_purchases; DELETE FROM store_item_hidden_dates; DELETE FROM store_items; DELETE FROM point_ledger;');
    manualPointAdjustment('kiur', 50, 'test');
    const id = Number(createStoreItem({ title: 'Kaks päevas', price: 1, visibility: 'both', stockType: 'daily_stock', dailyStockLimit: 2 }));
    purchaseStoreItem('kiur', id, '2026-10-23');
    purchaseStoreItem('kiur', id, '2026-10-23');
    expect(() => purchaseStoreItem('kiur', id, '2026-10-23')).toThrow('Täna otsas · Uueneb homme');
    expect(purchaseStoreItem('kiur', id, '2026-10-24').price).toBe(1);
  });
});
