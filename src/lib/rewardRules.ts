import db from '@/lib/db';
import { nowIso } from '@/lib/tasks';
import { ensureCurrentRewardPolicy } from '@/lib/server/rewards/policy';

// The reward configuration area in the parent hub stores a list of reward
// "rules". Today the only type is `learning_streak` (give stars when a child
// reaches a set number of consecutive study days), but the table and module are
// shaped so more scenarios can be added later without reworking the storage.
export type RewardRuleType = 'learning_streak';
export type RewardLearnerScope = 'both' | 'kiur' | 'kirsi';

export type RewardRule = {
  id: number;
  type: RewardRuleType;
  thresholdDays: number;
  rewardStars: number;
  learnerScope: RewardLearnerScope;
  enabled: boolean;
};

type RewardRuleRow = {
  id: number;
  type: string;
  thresholdDays: number;
  rewardStars: number;
  learnerScope: string;
  enabled: number;
};

export type RewardRuleInput = {
  type?: RewardRuleType;
  thresholdDays: number;
  rewardStars: number;
  learnerScope: RewardLearnerScope;
  enabled: boolean;
};

export type AwardedStreakReward = {
  ruleId: number;
  thresholdDays: number;
  amount: number;
};

function mapRow(row: RewardRuleRow): RewardRule {
  return {
    id: row.id,
    type: 'learning_streak',
    thresholdDays: row.thresholdDays,
    rewardStars: row.rewardStars,
    learnerScope: row.learnerScope === 'kiur' || row.learnerScope === 'kirsi' ? row.learnerScope : 'both',
    enabled: Boolean(row.enabled)
  };
}

export function listRewardRules(): RewardRule[] {
  const rows = db.prepare(`
    SELECT id, type, thresholdDays, rewardStars, learnerScope, enabled
    FROM reward_rules
    WHERE deletedAt IS NULL
    ORDER BY thresholdDays ASC, id ASC
  `).all() as RewardRuleRow[];
  return rows.map(mapRow);
}

function validate(input: RewardRuleInput) {
  const type: RewardRuleType = 'learning_streak';
  const thresholdDays = Number(input.thresholdDays);
  const rewardStars = Number(input.rewardStars);
  const learnerScope: RewardLearnerScope =
    input.learnerScope === 'kiur' || input.learnerScope === 'kirsi' ? input.learnerScope : 'both';
  if (!Number.isInteger(thresholdDays) || thresholdDays < 1 || thresholdDays > 365) {
    throw new Error('Päevade arv peab olema 1-365.');
  }
  if (!Number.isFinite(rewardStars) || rewardStars <= 0 || rewardStars > 1000) {
    throw new Error('Tähtede arv peab olema 0 ja 1000 vahel.');
  }
  return {
    type,
    thresholdDays,
    rewardStars: Math.round(rewardStars * 10) / 10,
    learnerScope,
    enabled: input.enabled !== false
  };
}

export function createRewardRule(input: RewardRuleInput) {
  const clean = validate(input);
  const now = nowIso();
  const result = db.prepare(`
    INSERT INTO reward_rules (type, thresholdDays, rewardStars, learnerScope, enabled, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(clean.type, clean.thresholdDays, clean.rewardStars, clean.learnerScope, clean.enabled ? 1 : 0, now, now);
  ensureCurrentRewardPolicy();
  return Number(result.lastInsertRowid);
}

export function updateRewardRule(id: number, input: RewardRuleInput) {
  const clean = validate(input);
  const result = db.prepare(`
    UPDATE reward_rules
    SET type = ?, thresholdDays = ?, rewardStars = ?, learnerScope = ?, enabled = ?, updatedAt = ?
    WHERE id = ? AND deletedAt IS NULL
  `).run(clean.type, clean.thresholdDays, clean.rewardStars, clean.learnerScope, clean.enabled ? 1 : 0, nowIso(), id);
  if (result.changes === 0) throw new Error('Auhinda ei leitud.');
  ensureCurrentRewardPolicy();
}

export function deleteRewardRule(id: number) {
  const result = db.prepare('UPDATE reward_rules SET deletedAt = ?, updatedAt = ? WHERE id = ? AND deletedAt IS NULL').run(nowIso(), nowIso(), id);
  if (result.changes > 0) ensureCurrentRewardPolicy();
}

// Reward rows linked to a specific attempt, used to surface earned rewards on
// the attempt result page.
export function getStreakRewardsForAttempt(attemptId: number): AwardedStreakReward[] {
  const rows = db.prepare(`
    SELECT ruleId, thresholdDays, amount
    FROM reward_rule_awards
    WHERE attemptId = ?
    ORDER BY thresholdDays ASC
  `).all(attemptId) as Array<{ ruleId: number; thresholdDays: number; amount: number }>;
  return rows.map((row) => ({ ruleId: row.ruleId, thresholdDays: row.thresholdDays, amount: row.amount }));
}
