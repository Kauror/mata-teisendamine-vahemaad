import { existsSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import db from '@/lib/db';
import { getStickerAlbum, isStickerAlbumEnabled, purchaseSticker, setStickerAlbumEnabled, stickerAlbumSwitches } from '@/lib/stickerAlbum';
import { ALL_STICKERS, STICKER_PAGES, STICKER_PRICE_STARS, pageById, pickSticker } from '@/lib/stickers';
import { getChildStore, getParentStoreDashboard } from '@/lib/store';
import { getBalance, manualPointAdjustment } from '@/lib/tasks';

beforeEach(() => {
  db.pragma('foreign_keys = OFF');
  db.exec("DELETE FROM child_stickers; DELETE FROM store_purchases; DELETE FROM point_ledger; DELETE FROM parent_settings WHERE key LIKE 'sticker_album_enabled:%';");
  db.pragma('foreign_keys = ON');
});

const key = (n: number) => `018f47f6-9f2c-4b9a-8a2e-0000000a${String(n).padStart(4, '0')}`;

describe('sticker catalogue', () => {
  it('has unique ids and exactly one golden sticker per ordinary page', () => {
    expect(new Set(ALL_STICKERS.map((sticker) => sticker.id)).size).toBe(ALL_STICKERS.length);
    expect(STICKER_PAGES.find((page) => page.family)?.stickers.map((sticker) => sticker.name)).toEqual(['Sipsu', 'Linnu', 'Sipsu näugub', 'Rõõmus Linnu']);
    for (const page of STICKER_PAGES.filter((entry) => !entry.family)) {
      expect(page.stickers.filter((sticker) => sticker.golden), page.id).toHaveLength(1);
      expect(page.stickers.length, page.id).toBe(8);
    }
  });

  it('has a file in public/ for every sticker picture', () => {
    for (const sticker of ALL_STICKERS.filter((entry) => entry.image)) {
      expect(sticker.image, sticker.id).toMatch(/^\/stickers\/[a-z0-9-]+\.svg$/);
      expect(existsSync(path.join(process.cwd(), 'public', sticker.image!)), sticker.id).toBe(true);
    }
  });

  it('picks the golden sticker less often than an ordinary one', () => {
    const page = pageById('mets')!;
    const counts = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      const picked = pickSticker(page.stickers, i / 1000)!;
      counts.set(picked.id, (counts.get(picked.id) ?? 0) + 1);
    }
    const golden = page.stickers.find((sticker) => sticker.golden)!;
    const ordinary = page.stickers.find((sticker) => !sticker.golden)!;
    expect(counts.get(golden.id)).toBeLessThan(counts.get(ordinary.id)!);
    expect(counts.get(golden.id)).toBeGreaterThan(0);
    expect(pickSticker([], 0.5)).toBeNull();
  });
});

describe('buying stickers', () => {
  it('spends the price, never repeats a sticker, and reports a full page', () => {
    manualPointAdjustment('kirsi', STICKER_PRICE_STARS * 8, 'test');
    const seen = new Set<string>();
    let last = null;
    for (let i = 0; i < 8; i++) {
      last = purchaseSticker('kirsi', 'mets', key(i), () => 0);
      expect(seen.has(last.sticker.id)).toBe(false);
      seen.add(last.sticker.id);
    }
    expect(last?.pageComplete).toBe(true);
    expect(getBalance('kirsi')).toBe(0);
    expect(getStickerAlbum('kirsi').owned).toHaveLength(8);
    expect(getStickerAlbum('kiur').owned).toHaveLength(0);
    manualPointAdjustment('kirsi', STICKER_PRICE_STARS, 'test');
    expect(() => purchaseSticker('kirsi', 'mets', key(99))).toThrow('täis');
    expect(getBalance('kirsi')).toBe(STICKER_PRICE_STARS);
  });

  it('refuses without enough stars or for an unknown page', () => {
    manualPointAdjustment('kiur', STICKER_PRICE_STARS - 1, 'test');
    expect(() => purchaseSticker('kiur', 'mets')).toThrow('Tähti');
    expect(() => purchaseSticker('kiur', 'nope')).toThrow();
    expect(getStickerAlbum('kiur').owned).toHaveLength(0);
  });

  it('a retry with the same purchase id pays once and returns the same sticker', () => {
    manualPointAdjustment('kiur', 10, 'test');
    const first = purchaseSticker('kiur', 'kosmos', key(1));
    const retry = purchaseSticker('kiur', 'kosmos', key(1));
    expect(retry.sticker.id).toBe(first.sticker.id);
    expect(getBalance('kiur')).toBe(10 - STICKER_PRICE_STARS);
    expect(getStickerAlbum('kiur').owned).toHaveLength(1);
    expect(() => purchaseSticker('kiur', 'meri', key(1))).toThrow();
    expect(() => purchaseSticker('kirsi', 'kosmos', key(1))).toThrow();
  });

  it('shows up as the latest purchase in the shop', () => {
    manualPointAdjustment('kiur', 10, 'test');
    const bought = purchaseSticker('kiur', 'riigid', key(2));
    expect(getChildStore('kiur').purchases[0]).toMatchObject({ titleSnapshot: `Kleeps: ${bought.sticker.emoji} ${bought.sticker.name}`, priceSnapshot: STICKER_PRICE_STARS });
  });
});

describe('parent switch (code review 5.12)', () => {
  it('is on for both children until the parent turns it off', () => {
    expect(stickerAlbumSwitches()).toEqual({ kiur: true, kirsi: true });
    expect(getStickerAlbum('kiur').enabled).toBe(true);
    expect(getChildStore('kiur').albumEnabled).toBe(true);
    expect(getParentStoreDashboard().stickerAlbum).toEqual({ kiur: true, kirsi: true });
  });

  it('turns one child off: no purchase, owned stickers kept, the other child unaffected', () => {
    manualPointAdjustment('kiur', 20, 'test');
    manualPointAdjustment('kirsi', 20, 'test');
    purchaseSticker('kiur', 'mets', key(901));
    setStickerAlbumEnabled('kiur', false);
    expect(isStickerAlbumEnabled('kiur')).toBe(false);
    expect(getChildStore('kiur').albumEnabled).toBe(false);
    expect(getStickerAlbum('kiur')).toMatchObject({ enabled: false, owned: [expect.objectContaining({ stickerId: expect.any(String) })] });
    const balance = getBalance('kiur');
    expect(() => purchaseSticker('kiur', 'mets', key(902))).toThrow('Kleepsualbum on praegu suletud.');
    expect(getBalance('kiur')).toBe(balance);
    // A retry of the purchase made while the album was on still answers.
    expect(purchaseSticker('kiur', 'mets', key(901)).pageId).toBe('mets');
    expect(getBalance('kiur')).toBe(balance);
    expect(purchaseSticker('kirsi', 'mets', key(903)).pageId).toBe('mets');
    setStickerAlbumEnabled('kiur', true);
    expect(purchaseSticker('kiur', 'mets', key(904)).pageId).toBe('mets');
  });
});
