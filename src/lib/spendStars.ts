import db from '@/lib/db';
import { getBalance, nowIso, type Learner } from '@/lib/tasks';

// Every way a child spends stars on something (a shop item, a sticker, a
// streak freeze) does the same five steps in one transaction:
//   1. a retry with the device's clientPurchaseId answers with the purchase
//      already made instead of paying again (store_purchases.clientPurchaseId
//      is unique, so one kind's id cannot be replayed as another kind);
//   2. the purchase's own checks (stock, album page, freezes held);
//   3. the balance check;
//   4. the negative point_ledger row;
//   5. the store_purchases row, so "Hiljuti ostetud" and the parent's list
//      explain where the stars went.
// Each caller describes only what differs.

export type EarlierPurchase = {
  id: number;
  storeItemId: number | null;
  learner: string;
  titleSnapshot: string;
  priceSnapshot: number;
  balanceAfterPurchase: number;
  metadataJson: string | null;
};

export type StarSpend = {
  price: number;
  ledger: {
    source: string;
    description: string;
    metadata: unknown;
    // A shop purchase points its ledger row at the item first and then at the
    // purchase row (linkToPurchase); the others leave sourceId empty.
    sourceId?: number | null;
    linkToPurchase?: boolean;
  };
  purchase: {
    storeItemId: number | null;
    title: string;
    description: string | null;
    visibility: string;
    stockType: string;
    metadata: unknown;
  };
};

export type SpentStars = {
  purchaseId: number;
  ledgerEntryId: number;
  balanceAfter: number;
  createdAt: string;
};

export function spendStars<R>(options: {
  learner: Learner;
  clientPurchaseId: string | null;
  // A retry: check that the earlier purchase is this one (throw if not) and
  // answer as the first call did.
  replay: (earlier: EarlierPurchase) => R;
  // The purchase's own checks, in their order; may also take stock.
  plan: () => StarSpend;
  // Rows that belong to this kind of purchase, then the answer.
  finish: (spent: SpentStars, spend: StarSpend) => R;
}): R {
  const { learner, clientPurchaseId } = options;
  const buy = db.transaction((): R => {
    if (clientPurchaseId) {
      const earlier = db.prepare(`
        SELECT id, storeItemId, learner, titleSnapshot, priceSnapshot, balanceAfterPurchase, metadataJson
        FROM store_purchases WHERE clientPurchaseId = ?
      `).get(clientPurchaseId) as EarlierPurchase | undefined;
      if (earlier) return options.replay(earlier);
    }

    const spend = options.plan();
    if (getBalance(learner) < spend.price) throw new Error('Tähti ei ole piisavalt.');

    const createdAt = nowIso();
    const ledgerEntryId = Number(db.prepare(`
      INSERT INTO point_ledger (learner, amount, source, sourceId, description, createdAt, metadataJson)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(learner, -spend.price, spend.ledger.source, spend.ledger.sourceId ?? null, spend.ledger.description, createdAt, JSON.stringify(spend.ledger.metadata)).lastInsertRowid);
    const balanceAfter = getBalance(learner);

    const purchaseId = Number(db.prepare(`
      INSERT INTO store_purchases (storeItemId, learner, titleSnapshot, descriptionSnapshot, priceSnapshot,
        visibilitySnapshot, stockTypeSnapshot, purchasedAt, ledgerEntryId, balanceAfterPurchase, metadataJson, clientPurchaseId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      spend.purchase.storeItemId,
      learner,
      spend.purchase.title,
      spend.purchase.description,
      spend.price,
      spend.purchase.visibility,
      spend.purchase.stockType,
      createdAt,
      ledgerEntryId,
      balanceAfter,
      JSON.stringify(spend.purchase.metadata),
      clientPurchaseId
    ).lastInsertRowid);

    if (spend.ledger.linkToPurchase) db.prepare('UPDATE point_ledger SET sourceId = ? WHERE id = ?').run(purchaseId, ledgerEntryId);
    return options.finish({ purchaseId, ledgerEntryId, balanceAfter, createdAt }, spend);
  });
  return buy();
}
