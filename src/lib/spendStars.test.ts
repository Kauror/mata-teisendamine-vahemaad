import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import db, { runMigrations } from '@/lib/db';
import { purchaseSticker, setStickerAlbumEnabled } from '@/lib/stickerAlbum';
import { STICKER_PAGES, STICKER_PRICE_STARS } from '@/lib/stickers';
import { createStoreItem, giftPoints, purchaseStoreItem } from '@/lib/store';
import { FREEZE_PRICE_STARS, heldFreezeCount, purchaseStreakFreeze } from '@/lib/streakFreeze';
import { getBalance, manualPointAdjustment } from '@/lib/tasks';

// spendStars (review 10.12): every purchase type pays once per client id, and
// the rows it writes look as they did before the helper.

beforeEach(() => {
  db.pragma('foreign_keys = OFF');
  db.exec(`DELETE FROM child_stickers; DELETE FROM store_purchases; DELETE FROM store_item_hidden_dates; DELETE FROM store_items;
    DELETE FROM streak_freezes; DELETE FROM point_ledger; DELETE FROM parent_settings WHERE key LIKE 'sticker_album_enabled:%';`);
  db.pragma('foreign_keys = ON');
  manualPointAdjustment('kiur', 100, 'test');
});

const key = (n: number) => `018f47f6-9f2c-4b9a-8a2e-0000000b${String(n).padStart(4, '0')}`;
const count = (sql: string) => (db.prepare(sql).get() as { count: number }).count;
const ledgerOf = (purchaseId: number) => db.prepare(`
  SELECT l.amount, l.source, l.sourceId, l.description, l.metadataJson FROM store_purchases p JOIN point_ledger l ON l.id = p.ledgerEntryId WHERE p.id = ?
`).get(purchaseId);

describe('a retry with the same client id pays once', () => {
  it('shop item', () => {
    const itemId = Number(createStoreItem({ title: 'Jäätis', price: 3, visibility: 'both', stockType: 'unlimited' }));
    const first = purchaseStoreItem('kiur', itemId, '2026-12-10', key(1));
    expect(purchaseStoreItem('kiur', itemId, '2026-12-10', key(1))).toEqual(first);
    expect(getBalance('kiur')).toBe(97);
    expect(count('SELECT COUNT(*) AS count FROM store_purchases')).toBe(1);
    expect(ledgerOf(first.purchaseId)).toEqual({
      amount: -3, source: 'store_purchase', sourceId: first.purchaseId, description: 'Ost: Jäätis',
      metadataJson: JSON.stringify({ stockType: 'unlimited', visibility: 'both' })
    });
  });

  it('sticker', () => {
    setStickerAlbumEnabled('kiur', true);
    const page = STICKER_PAGES[0].id;
    const first = purchaseSticker('kiur', page, key(2), () => 0.5);
    expect(purchaseSticker('kiur', page, key(2), () => 0.1)).toEqual(first);
    expect(getBalance('kiur')).toBe(100 - STICKER_PRICE_STARS);
    expect(count('SELECT COUNT(*) AS count FROM child_stickers')).toBe(1);
    const purchase = db.prepare('SELECT id, storeItemId, visibilitySnapshot, stockTypeSnapshot FROM store_purchases').get() as { id: number };
    expect(purchase).toMatchObject({ storeItemId: null, visibilitySnapshot: 'kiur', stockTypeSnapshot: 'unlimited' });
    expect(ledgerOf(purchase.id)).toMatchObject({ amount: -STICKER_PRICE_STARS, source: 'sticker_purchase', sourceId: null });
    expect(db.prepare('SELECT purchaseId FROM child_stickers').get()).toEqual({ purchaseId: purchase.id });
  });

  it('streak freeze', () => {
    const first = purchaseStreakFreeze('kiur', key(3));
    expect(purchaseStreakFreeze('kiur', key(3))).toEqual(first);
    expect(heldFreezeCount('kiur')).toBe(1);
    expect(getBalance('kiur')).toBe(100 - FREEZE_PRICE_STARS);
    const purchase = db.prepare('SELECT id, ledgerEntryId FROM store_purchases').get() as { id: number; ledgerEntryId: number };
    expect(ledgerOf(purchase.id)).toEqual({
      amount: -FREEZE_PRICE_STARS, source: 'streak_freeze', sourceId: null, description: 'Külmutus ❄️',
      metadataJson: JSON.stringify({ price: FREEZE_PRICE_STARS })
    });
    expect(db.prepare('SELECT ledgerEntryId FROM streak_freezes').get()).toEqual({ ledgerEntryId: purchase.ledgerEntryId });
  });

  it('gift, through its own clientGiftId column', () => {
    const first = giftPoints('kiur', 'kirsi', 5, key(4));
    expect(giftPoints('kiur', 'kirsi', 5, key(4))).toEqual(first);
    expect(getBalance('kiur')).toBe(95);
    expect(getBalance('kirsi')).toBe(5);
    expect(db.prepare("SELECT clientGiftId FROM point_ledger WHERE source = 'point_gift' ORDER BY id").all()).toEqual([{ clientGiftId: key(4) }, { clientGiftId: null }]);
    expect(() => giftPoints('kiur', 'kirsi', 6, key(4))).toThrow('Seda kingitust ei saa korrata.');
  });

  it('one kind\'s client id cannot be replayed as another kind', () => {
    const itemId = Number(createStoreItem({ title: 'Jäätis', price: 3, visibility: 'both', stockType: 'unlimited' }));
    purchaseStreakFreeze('kiur', key(5));
    expect(() => purchaseStoreItem('kiur', itemId, '2026-12-10', key(5))).toThrow('Seda ostu ei saa korrata.');
    setStickerAlbumEnabled('kiur', true);
    expect(() => purchaseSticker('kiur', STICKER_PAGES[0].id, key(5))).toThrow('Seda ostu ei saa korrata.');
    purchaseStoreItem('kiur', itemId, '2026-12-10', key(6));
    expect(() => purchaseStreakFreeze('kiur', key(6))).toThrow('Seda ostu ei saa korrata.');
    expect(getBalance('kiur')).toBe(100 - FREEZE_PRICE_STARS - 3);
  });

  it('a failed check rolls back everything, stock included', () => {
    const itemId = Number(createStoreItem({ title: 'Kallis', price: 500, visibility: 'both', stockType: 'fixed_stock', fixedStockRemaining: 1 }));
    expect(() => purchaseStoreItem('kiur', itemId, '2026-12-10', key(7))).toThrow();
    expect(db.prepare('SELECT fixedStockRemaining FROM store_items WHERE id = ?').get(itemId)).toEqual({ fixedStockRemaining: 1 });
    expect(count('SELECT COUNT(*) AS count FROM store_purchases')).toBe(0);
  });
});

describe('migration 27 point_gift_client_id', () => {
  it('copies each earlier gift\'s client id from its metadata to the sent row only', () => {
    const connection = new Database(':memory:');
    try {
      runMigrations(connection, 26);
      const insert = connection.prepare(`INSERT INTO point_ledger (learner, amount, source, description, createdAt, metadataJson) VALUES (?, ?, 'point_gift', 'x', '2026-12-01T09:00:00.000Z', ?)`);
      insert.run('kiur', -2, JSON.stringify({ direction: 'sent', from: 'kiur', to: 'kirsi', clientGiftId: 'g1' }));
      insert.run('kirsi', 2, JSON.stringify({ direction: 'received', from: 'kiur', to: 'kirsi', giftLedgerId: 1 }));
      insert.run('kirsi', -1, JSON.stringify({ direction: 'sent', from: 'kirsi', to: 'kiur' }));
      insert.run('kiur', 1, 'not json');
      runMigrations(connection);
      expect(connection.prepare('SELECT id, clientGiftId FROM point_ledger ORDER BY id').all()).toEqual([
        { id: 1, clientGiftId: 'g1' }, { id: 2, clientGiftId: null }, { id: 3, clientGiftId: null }, { id: 4, clientGiftId: null }
      ]);
      expect(() => connection.prepare("INSERT INTO point_ledger (learner, amount, source, description, createdAt, clientGiftId) VALUES ('kiur', -1, 'point_gift', 'x', 'now', 'g1')").run()).toThrow(/UNIQUE/);
    } finally {
      connection.close();
    }
  });
});
