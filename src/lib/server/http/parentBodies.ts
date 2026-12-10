import type { RewardLearnerScope, RewardRuleInput } from '@/lib/rewardRules';
import type { createStoreItem, StoreStockType, StoreVisibility } from '@/lib/store';

// The request bodies the parent's store-item and reward-rule routes accept,
// read once here for both the create and the edit route of each.

export function storeItemInputFromBody(body: Record<string, unknown>): Parameters<typeof createStoreItem>[0] {
  return {
    title: String(body.title || ''),
    description: String(body.description || ''),
    // No default: an empty price or 0 used to be saved as 15 (audit 4.12). A
    // missing price is NaN and an empty one 0; validation refuses both.
    price: Number(body.price ?? Number.NaN),
    visibility: body.visibility as StoreVisibility,
    stockType: body.stockType as StoreStockType,
    fixedStockRemaining: body.fixedStockRemaining === '' || body.fixedStockRemaining === null ? null : Number(body.fixedStockRemaining),
    dailyStockLimit: body.dailyStockLimit === '' || body.dailyStockLimit === null ? null : Number(body.dailyStockLimit),
    availableFrom: body.availableFrom ? String(body.availableFrom) : null,
    availableUntil: body.availableUntil ? String(body.availableUntil) : null,
    availableWeekdays: Array.isArray(body.availableWeekdays) ? body.availableWeekdays.map(Number) : [],
    isActive: body.isActive !== false
  };
}

export function rewardRuleInputFromBody(body: Record<string, unknown>): RewardRuleInput {
  return {
    type: 'learning_streak',
    thresholdDays: Number(body.thresholdDays),
    rewardStars: Number(body.rewardStars),
    learnerScope: (body.learnerScope as RewardLearnerScope) || 'both',
    enabled: body.enabled !== false
  };
}
