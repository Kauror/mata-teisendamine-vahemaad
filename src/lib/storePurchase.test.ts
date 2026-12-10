import { beforeEach, describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { createStoreItem, getChildStore, getParentStoreDashboard, giftPoints, hideStoreItemToday, purchaseStoreItem } from '@/lib/store';
import { heldFreezeCount, purchaseStreakFreeze } from '@/lib/streakFreeze';
import { getBalance, manualPointAdjustment } from '@/lib/tasks';

// C8: a purchase carries a client-generated id. A retry after a lost response
// returns the original purchase instead of buying a second time.

beforeEach(() => {
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM store_purchases; DELETE FROM store_item_hidden_dates; DELETE FROM store_items; DELETE FROM streak_freezes; DELETE FROM point_ledger;');
  db.pragma('foreign_keys = ON');
  manualPointAdjustment('kiur', 10, 'test');
});

function item(stockType: 'unlimited' | 'fixed_stock' = 'unlimited') {
  return Number(createStoreItem({ title: 'Jäätis', price: 3, visibility: 'both', stockType, fixedStockRemaining: stockType === 'fixed_stock' ? 2 : null }));
}

describe('store purchase retry', () => {
  it('buys once for one purchase id, however often it is retried', () => {
    const id = item('fixed_stock');
    const first = purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c801');
    const retry = purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c801');
    expect(retry).toEqual(first);
    expect(getBalance('kiur')).toBe(7);
    expect((db.prepare('SELECT COUNT(*) AS count FROM store_purchases').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT fixedStockRemaining FROM store_items WHERE id = ?').get(id) as { fixedStockRemaining: number }).fixedStockRemaining).toBe(1);
  });

  it('a new purchase id buys again', () => {
    const id = item();
    purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c802');
    purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c803');
    expect(getBalance('kiur')).toBe(4);
  });

  it('refuses a purchase id reused for another item or child', () => {
    const id = item();
    const other = item();
    purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c804');
    expect(() => purchaseStoreItem('kiur', other, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c804')).toThrow();
    expect(getBalance('kiur')).toBe(7);
  });
});

// Audit 4.12 P3: the lists read the hidden items and the bought one-time
// items in one query each instead of per item; the states must not change.
describe('store lists', () => {
  it('shows hidden and bought one-time items as before', () => {
    const plain = item();
    const once = Number(createStoreItem({ title: 'Kino', price: 2, visibility: 'both', stockType: 'one_time_global' }));
    const onceOther = Number(createStoreItem({ title: 'Batuut', price: 2, visibility: 'both', stockType: 'one_time_global' }));
    const hidden = item();
    hideStoreItemToday(hidden);
    purchaseStoreItem('kiur', once, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c805');

    const child = getChildStore('kirsi');
    const states = new Map(child.items.map((row) => [row.id, row.state]));
    expect(states.get(once)).toBe('already_bought');
    expect(states.has(hidden)).toBe(false);
    expect(states.get(plain)).toBe('not_enough_stars');
    expect(getChildStore('kiur').items.find((row) => row.id === onceOther)?.state).toBe('available');

    const parent = new Map(getParentStoreDashboard().items.map((row) => [row.id, row]));
    expect(parent.get(once)).toMatchObject({ boughtOnce: true, hiddenToday: false });
    expect(parent.get(onceOther)).toMatchObject({ boughtOnce: false });
    expect(parent.get(hidden)).toMatchObject({ hiddenToday: true });
  });
});

// Audit 4.12 #14: gifts and streak freezes spend stars too, and had no retry
// key: a lost response plus a re-tap transferred twice.
describe('gift retry', () => {
  const key = '018f47f6-9f2c-4b9a-8a2e-00000000c811';

  it('transfers once for one gift id, however often it is retried', () => {
    giftPoints('kiur', 'kirsi', 2, key);
    const retry = giftPoints('kiur', 'kirsi', 2, key);
    expect(retry).toEqual({ balance: 8 });
    expect(getBalance('kiur')).toBe(8);
    expect(getBalance('kirsi')).toBe(2);
  });

  it('a new gift id or no id gifts again', () => {
    giftPoints('kiur', 'kirsi', 1, key);
    giftPoints('kiur', 'kirsi', 1, '018f47f6-9f2c-4b9a-8a2e-00000000c812');
    giftPoints('kiur', 'kirsi', 1);
    expect(getBalance('kiur')).toBe(7);
  });

  it('refuses a gift id reused for another amount', () => {
    giftPoints('kiur', 'kirsi', 1, key);
    expect(() => giftPoints('kiur', 'kirsi', 2, key)).toThrow();
    expect(getBalance('kiur')).toBe(9);
  });
});

describe('streak freeze retry', () => {
  const key = '018f47f6-9f2c-4b9a-8a2e-00000000c821';

  it('buys one freeze for one purchase id, however often it is retried', () => {
    manualPointAdjustment('kiur', 30, 'test');
    const first = purchaseStreakFreeze('kiur', key);
    const retry = purchaseStreakFreeze('kiur', key);
    expect(retry).toEqual(first);
    expect(heldFreezeCount('kiur')).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM store_purchases').get() as { count: number }).count).toBe(1);
  });

  it('does not let a shop purchase id and a freeze id stand in for each other', () => {
    manualPointAdjustment('kiur', 30, 'test');
    const id = item();
    purchaseStoreItem('kiur', id, undefined, key);
    expect(() => purchaseStreakFreeze('kiur', key)).toThrow();
    purchaseStreakFreeze('kiur', '018f47f6-9f2c-4b9a-8a2e-00000000c822');
    expect(() => purchaseStoreItem('kiur', id, undefined, '018f47f6-9f2c-4b9a-8a2e-00000000c822')).toThrow();
    expect(heldFreezeCount('kiur')).toBe(1);
  });
});

// B5: availability dates are compared as text against app dates, so they must
// be real calendar dates and the range must not be reversed.
describe('store item availability dates', () => {
  const base = { title: 'Kino', price: 2, visibility: 'both' as const, stockType: 'unlimited' as const };

  it('accepts real dates, an open range and no dates', () => {
    expect(() => createStoreItem({ ...base, availableFrom: '2026-12-01', availableUntil: '2026-12-31' })).not.toThrow();
    expect(() => createStoreItem({ ...base, availableFrom: '2026-12-10', availableUntil: '2026-12-10' })).not.toThrow();
    expect(() => createStoreItem({ ...base, availableFrom: '2026-12-01' })).not.toThrow();
    expect(() => createStoreItem({ ...base, availableFrom: null, availableUntil: null })).not.toThrow();
  });

  it.each(['2026-02-30', '2026-13-01', '10.12.2026', '2026-1-5', 'homme'])('refuses %s', (value) => {
    expect(() => createStoreItem({ ...base, availableFrom: value })).toThrow('Kuupäev peab olema kujul AAAA-KK-PP.');
    expect(() => createStoreItem({ ...base, availableUntil: value })).toThrow('Kuupäev peab olema kujul AAAA-KK-PP.');
  });

  it('refuses a start after the end', () => {
    expect(() => createStoreItem({ ...base, availableFrom: '2026-12-31', availableUntil: '2026-12-01' })).toThrow('Saadavuse algus ei saa olla hiljem kui lõpp.');
  });
});
