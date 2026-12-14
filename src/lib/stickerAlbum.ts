import { randomInt } from 'node:crypto';
import db from '@/lib/db';
import { CHILD_PROFILES } from '@/lib/profiles';
import { getBalance, nowIso, todayDateString, type Learner } from '@/lib/tasks';
import { spendStars } from '@/lib/spendStars';
import { STICKER_GIFT_PRICE_STARS, STICKER_PRICE_STARS, pageById, pickSticker, stickerById, type Sticker } from '@/lib/stickers';

// giftedBy: the other child, when this sticker came as their gift.
export type OwnedSticker = { stickerId: string; acquiredAt: string; giftedBy?: Learner };

export type StickerAlbum = {
  learner: Learner;
  // The parent's switch (Vanem → Pood). Off: the shop card and the home
  // header button are hidden and no sticker can be bought; owned stickers stay.
  enabled: boolean;
  balance: number;
  price: number;
  giftPrice: number;
  // The other child's stickers, so a gift they already have is not offered.
  sibling: { learner: Learner; enabled: boolean; owned: string[] };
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

const siblingOf = (learner: Learner): Learner => CHILD_PROFILES[learner].sibling;

// A gifted sticker's purchaseId points at the giver's store_purchases row, so
// a row paid for by the other child is a gift from them.
function ownedStickers(learner: Learner): OwnedSticker[] {
  const rows = db.prepare(`
    SELECT cs.stickerId, cs.acquiredAt, sp.learner AS payer
    FROM child_stickers cs LEFT JOIN store_purchases sp ON sp.id = cs.purchaseId
    WHERE cs.learner = ? ORDER BY cs.acquiredAt, cs.id
  `).all(learner) as Array<{ stickerId: string; acquiredAt: string; payer: string | null }>;
  return rows
    // A sticker retired from the catalogue stays in the table but is not shown.
    .filter((row) => stickerById(row.stickerId) !== null)
    .map(({ stickerId, acquiredAt, payer }) => (payer && payer !== learner
      ? { stickerId, acquiredAt, giftedBy: payer as Learner }
      : { stickerId, acquiredAt }));
}

export function getStickerAlbum(learner: Learner): StickerAlbum {
  const sibling = siblingOf(learner);
  return {
    learner,
    enabled: isStickerAlbumEnabled(learner),
    balance: getBalance(learner),
    price: STICKER_PRICE_STARS,
    giftPrice: STICKER_GIFT_PRICE_STARS,
    sibling: { learner: sibling, enabled: isStickerAlbumEnabled(sibling), owned: [...ownedIds(sibling)] },
    owned: ownedStickers(learner)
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
  let bought: Sticker | null = null;
  return spendStars({
    learner,
    clientPurchaseId,
    replay: (earlier): StickerPurchaseResult => {
      const meta = earlier.metadataJson ? (JSON.parse(earlier.metadataJson) as { kind?: string; stickerId?: string; pageId?: string }) : {};
      const sticker = meta.stickerId ? stickerById(meta.stickerId) : null;
      if (earlier.storeItemId !== null || meta.kind !== 'sticker' || earlier.learner !== learner || meta.pageId !== pageId || !sticker) {
        throw new Error('Seda ostu ei saa korrata.');
      }
      return resultFor(learner, sticker, pageId, earlier.balanceAfterPurchase);
    },
    plan: () => {
      // A retry of a purchase made while the album was on still answers above.
      if (!isStickerAlbumEnabled(learner)) throw new Error('Kleepsualbum on praegu suletud.');
      const page = pageById(pageId);
      if (!page) throw new Error('Sellist albumi lehte ei ole.');
      const owned = ownedIds(learner);
      const sticker = pickSticker(page.stickers.filter((entry) => !owned.has(entry.id)), roll());
      if (!sticker) throw new Error('See leht on juba täis.');
      bought = sticker;
      const title = `Kleeps: ${sticker.emoji} ${sticker.name}`;
      // Also a shop purchase with no storeItemId, like the freeze.
      return {
        price: STICKER_PRICE_STARS,
        ledger: { source: 'sticker_purchase', description: title, metadata: { stickerId: sticker.id, pageId } },
        purchase: {
          storeItemId: null,
          title,
          description: `Kleepsualbum: ${page.title}`,
          visibility: learner,
          stockType: 'unlimited',
          metadata: { kind: 'sticker', stickerId: sticker.id, pageId, date: todayDateString() }
        }
      };
    },
    finish: ({ purchaseId, balanceAfter, createdAt }): StickerPurchaseResult => {
      const sticker = bought!;
      db.prepare('INSERT INTO child_stickers (learner, stickerId, purchaseId, acquiredAt) VALUES (?, ?, ?, ?)')
        .run(learner, sticker.id, purchaseId, createdAt);
      return resultFor(learner, sticker, pageId, balanceAfter);
    }
  });
}

export type StickerGiftResult = { sticker: Sticker; to: Learner; balanceAfter: number };


// Gives one sticker the child owns to the other child (KO 14.12). The sticker
// moves: it leaves the giver's album (the giver can get it again later) and
// lands in the receiver's. Giving costs the giver STICKER_GIFT_PRICE_STARS, so
// it is a spend like a purchase: in "Hiljuti ostetud", the parent's list and
// the ledger (source sticker_gift). `clientPurchaseId` is the retry key.
export function giftSticker(from: Learner, stickerId: string, clientPurchaseId: string | null = null): StickerGiftResult {
  const to = siblingOf(from);
  return spendStars({
    learner: from,
    clientPurchaseId,
    replay: (earlier): StickerGiftResult => {
      const meta = earlier.metadataJson ? (JSON.parse(earlier.metadataJson) as { kind?: string; stickerId?: string; to?: string }) : {};
      const sticker = meta.stickerId ? stickerById(meta.stickerId) : null;
      if (earlier.storeItemId !== null || meta.kind !== 'sticker_gift' || earlier.learner !== from || meta.stickerId !== stickerId || !sticker) {
        throw new Error('Seda kingitust ei saa korrata.');
      }
      return { sticker, to, balanceAfter: earlier.balanceAfterPurchase };
    },
    plan: () => {
      if (!isStickerAlbumEnabled(from)) throw new Error('Kleepsualbum on praegu suletud.');
      if (!isStickerAlbumEnabled(to)) throw new Error(`${CHILD_PROFILES[to].adessive} on album praegu suletud.`);
      const sticker = stickerById(stickerId);
      if (!sticker || !ownedIds(from).has(sticker.id)) throw new Error('Sul ei ole seda kleepsu.');
      if (ownedIds(to).has(sticker.id)) throw new Error(`${CHILD_PROFILES[to].adessive} on see kleeps juba olemas.`);
      const title = `Kingitud kleeps ${CHILD_PROFILES[to].allative}: ${sticker.emoji} ${sticker.name}`;
      return {
        price: STICKER_GIFT_PRICE_STARS,
        ledger: { source: 'sticker_gift', description: title, metadata: { stickerId: sticker.id, from, to } },
        purchase: {
          storeItemId: null,
          title,
          description: 'Kleepsualbum: kingitus',
          visibility: from,
          stockType: 'unlimited',
          metadata: { kind: 'sticker_gift', stickerId: sticker.id, from, to, date: todayDateString() }
        }
      };
    },
    finish: ({ purchaseId, balanceAfter, createdAt }): StickerGiftResult => {
      const sticker = stickerById(stickerId)!;
      db.prepare('DELETE FROM child_stickers WHERE learner = ? AND stickerId = ?').run(from, sticker.id);
      db.prepare('INSERT INTO child_stickers (learner, stickerId, purchaseId, acquiredAt) VALUES (?, ?, ?, ?)')
        .run(to, sticker.id, purchaseId, createdAt);
      return { sticker, to, balanceAfter };
    }
  });
}
