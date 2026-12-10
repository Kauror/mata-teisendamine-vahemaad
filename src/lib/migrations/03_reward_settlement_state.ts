import { addColumn, type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function applyRewardSettlementState(connection: DatabaseConnection) {
  // Explicit reward eligibility per attempt (RTM-003). Only 'eligible' attempts
  // enter the canonical reward projection; 'withheld' (rejected/unpermitted) and
  // 'needs_review' attempts never award, affect caps/decay/streaks, nor can they
  // throw an unknown-policy error inside a later valid learner's projection.
  addColumn(connection, 'attempts', 'rewardSettlementStatus', "TEXT NOT NULL DEFAULT 'eligible'");
  addColumn(connection, 'attempts', 'recordBeforeRun', 'INTEGER');
  addColumn(connection, 'attempts', 'requiredScore', 'INTEGER');
  addColumn(connection, 'attempts', 'sprintQualified', 'INTEGER');
  addColumn(connection, 'attempts', 'qualificationRuleVersion', 'TEXT');
  // Hiding history must not remove the accounting source row.
  addColumn(connection, 'attempts', 'deletedAt', 'TEXT');
  addColumn(connection, 'attempts', 'deletedReason', 'TEXT');

  // Cure any already-poisoned data: a protocol-v2 attempt that was never
  // projected has no reward components. Those are exactly the unpermitted /
  // needs-review attempts that must be excluded from reward projection.
  connection.exec(`
    UPDATE attempts SET rewardSettlementStatus = 'withheld'
    WHERE protocolVersion = 2
      AND id NOT IN (SELECT DISTINCT attemptId FROM attempt_reward_components);
  `);

  connection.exec(`
    CREATE INDEX IF NOT EXISTS idx_attempts_reward_settlement
      ON attempts(learner, rewardSettlementStatus, protocolVersion);
    CREATE INDEX IF NOT EXISTS idx_attempts_sprint_qualification
      ON attempts(learner, subject, topic, effectiveCompletedAt, clientAttemptId, id);
  `);

  addColumn(connection, 'monthly_competition_awards', 'configuredPrizeStars', 'REAL');
  addColumn(connection, 'monthly_competition_awards', 'prizePolicyVersion', 'TEXT');
  addColumn(connection, 'monthly_competition_awards', 'settledAt', 'TEXT');
  // Existing awards predate policy snapshots; their actually awarded amount is
  // the only safe historical policy value we can infer.
  connection.exec(`
    UPDATE monthly_competition_awards
    SET configuredPrizeStars = prizeStars,
        prizePolicyVersion = COALESCE(prizePolicyVersion, 'legacy-unsnapshotted'),
        settledAt = COALESCE(settledAt, createdAt)
    WHERE configuredPrizeStars IS NULL OR prizePolicyVersion IS NULL OR settledAt IS NULL
  `);
}

export const migration: Migration = {
  id: 3,
  name: 'reward_settlement_state',
  checksumSource: 'reward_settlement_state:v1:2026-07-12',
  up: applyRewardSettlementState
};
