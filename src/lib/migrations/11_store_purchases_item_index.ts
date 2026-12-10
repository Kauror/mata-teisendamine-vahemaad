import { type Migration } from '@/lib/migrations/helpers';

export const migration: Migration = {
  id: 11,
  name: 'store_purchases_item_index',
  checksumSource: 'store_purchases_item_index:v1:2026-10-15',
  // The store's per-item daily-stock and one-time checks seek one item's
  // purchases (store.ts getDailyUsed / oneTimeBought).
  up: (connection) => {
    connection.exec('CREATE INDEX IF NOT EXISTS idx_store_purchases_item ON store_purchases(storeItemId, purchasedAt)');
  }
};
