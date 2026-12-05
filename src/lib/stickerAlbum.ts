import { randomInt } from 'node:crypto';
import db from '@/lib/db';
import { getBalance, nowIso, todayDateString, type Learner } from '@/lib/tasks';
import { STICKER_PRICE_STARS, pageById, pickSticker, stickerById, type Sticker } from '@/lib/stickers';

export type OwnedSticker = { stickerId: string; acquiredAt: string };

export type StickerAlbum = {
  learner: Learner;
  // The parent's switch (Vanem → Pood). Off: the shop card and the home
  // header button are hidden and no sticker can be bought; owned stickers stay.
  enabled: boolean;
  balance: number;
  price: number;
  owned: OwnedSticker[];
};

export type StickerPurchaseResult = {
  sticker: Sticker;
  pageId: string;
  pageComplete: boolean;
  balanceAfter: number;
};

// Code review 5.12: the album had no parent switch. Kept per child in
// parent_settings like the family notice, so no migration is needed; a child
// with no row has the album on, as it was when the album went live.
const ALBUM_ENABLED_KEY = (learner: Learner) => `sticker_album_enabled:${learner}`;

export function isStickerAlbumEnabled(learner: Learner): boolean {
  const row = db.prepare('SELECT value FROM parent_settings WHERE key = ?').get(ALBUM_ENABLED_KEY(learner)) as { value: string } | undefined;
  return row?.value !== '0';
}

export function setStickerAlbumEnabled(learner: Learner, enabled: boolean): boolean {
  db.prepare(`
    INSERT INTO parent_settings (key, value, updatedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(ALBUM_ENABLED_KEY(learner), enabled ? '1' : '0', nowIso());
  return enabled;
}

export function stickerAlbumSwitches(): Record<Learner, boolean> {
  return { kiur: isStickerAlbumEnabled('kiur'), kirsi: isStickerAlbumEnabled('kirsi') };
}

function ownedIds(learner: Learner) {
  const rows = db.prepare('SELECT stickerId FROM child_stickers WHERE learner = ?').all(learner) as Array<{ stickerId: string }>;
  return new Set(rows.map((row) => row.stickerId));
}

export function getStickerAlbum(learner: Learner): StickerAlbum {
  const owned = db.prepare('SELECT stickerId, acquiredAt FROM child_stickers WHERE learner = ? ORDER BY acquiredAt, id').all(learner) as OwnedSticker[];
  return {
    learner,
    enabled: isStickerAlbumEnabled(learner),
    balance: getBalance(learner),
    price: STICKER_PRICE_STARS,
    // A sticker retired from the catalogue stays in the table but is not shown.
    owned: owned.filter((row) => stickerById(row.stickerId) !== null)
  };
}

function resultFor(learner: Learner, sticker: Sticker, pageId: string, balanceAfter: number): StickerPurchaseResult {
  const page = pageById(pageId);
  const owned = ownedIds(learner);
  return {
    sticker,
    pageId,
    pageComplete: Boolean(page && page.stickers.every((entry) => owned.has(entry.id))),
    balanceAfter
  };
}

// The child picks an album page and pays for one sticker; the server picks
// which of that page's missing stickers it is. `roll` is injectable for tests.
//
// `clientPurchaseId` is the device's retry key, as for a shop purchase: a
// re-tap after a lost response gets the sticker already bought instead of
// paying again. It shares store_purchases.clientPurchaseId (unique), so a
// shop or freeze id cannot be replayed as a sticker.
export function purchaseSticker(
  learner: Learner,
  pageId: string,
  clientPurchaseId: string | null = null,
  roll: () => number = () => randomInt(0, 1_000_000) / 1_000_000
): StickerPurchaseResult {
  const buy = db.transaction((): StickerPurchaseResult => {
    if (clientPurchaseId) {
      const earlier = db.prepare('SELECT storeItemId, learner, balanceAfterPurchase, metadataJson FROM store_purchases WHERE clientPurchaseId = ?')
        .get(clientPurchaseId) as { storeItemId: number | null; learner: string; balanceAfterPurchase: number; metadataJson: string | null } | undefined;
      if (earlier) {
        const meta = earlier.metadataJson ? (JSON.parse(earlier.metadataJson) as { kind?: string; stickerId?: string; pageId?: string }) : {};
        const sticker = meta.stickerId ? stickerById(meta.stickerId) : null;
        if (earlier.storeItemId !== null || meta.kind !== 'sticker' || earlier.learner !== learner || meta.pageId !== pageId || !sticker) {
          throw new Error('Seda ostu ei saa korrata.');
        }
        return resultFor(learner, sticker, pageId, earlier.balanceAfterPurchase);
      }
    }

    // A retry of a purchase made while the album was on still answers above.
    if (!isStickerAlbumEnabled(learner)) throw new Error('Kleepsualbum on praegu suletud.');
    const page = pageById(pageId);
    if (!page) throw new Error('Sellist albumi lehte ei ole.');
    const owned = ownedIds(learner);
    const sticker = pickSticker(page.stickers.filter((entry) => !owned.has(entry.id)), roll());
    if (!sticker) throw new Error('See leht on juba täis.');
    if (getBalance(learner) < STICKER_PRICE_STARS) throw new Error('Tähti ei ole piisavalt.');

    const createdAt = nowIso();
    const title = `Kleeps: ${sticker.emoji} ${sticker.name}`;
    const ledger = db.prepare(`
      INSERT INTO point_ledger (learner, amount, source, description, createdAt, metadataJson)
      VALUES (?, ?, 'sticker_purchase', ?, ?, ?)
    `).run(learner, -STICKER_PRICE_STARS, title, createdAt, JSON.stringify({ stickerId: sticker.id, pageId }));
    const balanceAfter = getBalance(learner);

    // Also a shop purchase with no storeItemId, like the freeze: the child's
    // "Hiljuti ostetud" and the parent's purchase list then explain where the
    // stars went, and the retry key above has a home.
    const purchase = db.prepare(`
      INSERT INTO store_purchases (storeItemId, learner, titleSnapshot, descriptionSnapshot, priceSnapshot,
        visibilitySnapshot, stockTypeSnapshot, purchasedAt, ledgerEntryId, balanceAfterPurchase, metadataJson, clientPurchaseId)
      VALUES (NULL, ?, ?, ?, ?, ?, 'unlimited', ?, ?, ?, ?, ?)
    `).run(
      learner,
      title,
      `Kleepsualbum: ${page.title}`,
      STICKER_PRICE_STARS,
      learner,
      createdAt,
      Number(ledger.lastInsertRowid),
      balanceAfter,
      JSON.stringify({ kind: 'sticker', stickerId: sticker.id, pageId, date: todayDateString() }),
      clientPurchaseId
    );

    db.prepare('INSERT INTO child_stickers (learner, stickerId, purchaseId, acquiredAt) VALUES (?, ?, ?, ?)')
      .run(learner, sticker.id, Number(purchase.lastInsertRowid), createdAt);

    return resultFor(learner, sticker, pageId, balanceAfter);
  });
  return buy();
}
