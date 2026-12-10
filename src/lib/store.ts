import db from '@/lib/db';
import { appDayTextBracket, notDatePrefixed } from '@/lib/appDayWindow';
import { formatStars } from '@/lib/formatStars';
import { isStickerAlbumEnabled, stickerAlbumSwitches } from '@/lib/stickerAlbum';
import { getStreakFreezeState } from '@/lib/streakFreeze';
import { getBalance, getBalances, isoToAppDate, Learner, nowIso, todayDateString } from '@/lib/tasks';

export type StoreVisibility = 'kiur' | 'kirsi' | 'both';
export type StoreStockType = 'unlimited' | 'fixed_stock' | 'daily_stock' | 'one_time_global';
export type StoreItemState = 'available' | 'not_enough_stars' | 'out_of_stock' | 'daily_limit_reached' | 'not_available_yet' | 'not_available_today' | 'expired' | 'already_bought';

export type StoreItemRow = {
  id: number;
  title: string;
  description: string | null;
  price: number;
  visibility: StoreVisibility;
  stockType: StoreStockType;
  fixedStockRemaining: number | null;
  dailyStockLimit: number | null;
  availableFrom: string | null;
  availableUntil: string | null;
  availableWeekdaysJson: string | null;
  isActive: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type StoreChildItem = StoreItemRow & {
  state: StoreItemState;
  stateLabel: string;
  canBuy: boolean;
  missingStars: number;
  dailyRemaining: number | null;
};

export type StorePurchase = {
  id: number;
  storeItemId: number | null;
  learner: Learner;
  titleSnapshot: string;
  descriptionSnapshot: string | null;
  priceSnapshot: number;
  visibilitySnapshot: StoreVisibility;
  stockTypeSnapshot: StoreStockType;
  purchasedAt: string;
  ledgerEntryId: number;
  balanceAfterPurchase: number;
  metadataJson: string | null;
};

const WEEKDAY_NAMES = ['esmaspäeval', 'teisipäeval', 'kolmapäeval', 'neljapäeval', 'reedel', 'laupäeval', 'pühapäeval'];

function weekdayForDate(date: string) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function formatDate(date: string) {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

function parseWeekdays(raw: string | null) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7) as number[] : [];
  } catch {
    return [];
  }
}

function nextWeekdayLabel(days: number[], todayWeekday: number) {
  if (!days.length) return 'valitud päeval';
  const next = days
    .map((day) => ({ day, distance: (day - todayWeekday + 7) % 7 || 7 }))
    .sort((a, b) => a.distance - b.distance)[0]?.day;
  return next ? WEEKDAY_NAMES[next - 1] : 'valitud päeval';
}

function validateItemInput(input: {
  title: string;
  description?: string | null;
  price: number;
  visibility: StoreVisibility;
  stockType: StoreStockType;
  fixedStockRemaining?: number | null;
  dailyStockLimit?: number | null;
  availableFrom?: string | null;
  availableUntil?: string | null;
  availableWeekdays?: number[];
  isActive?: boolean;
}) {
  const title = input.title.trim();
  const description = (input.description || '').trim();
  if (!title) throw new Error('Nimi on kohustuslik.');
  if (title.length > 80) throw new Error('Nimi võib olla kuni 80 märki.');
  if (description.length > 300) throw new Error('Kirjeldus võib olla kuni 300 märki.');
  if (!Number.isInteger(input.price) || input.price < 1 || input.price > 9999) throw new Error('Hind peab olema 1-9999 tähte.');
  if (!['kiur', 'kirsi', 'both'].includes(input.visibility)) throw new Error('Vale nähtavus.');
  if (!['unlimited', 'fixed_stock', 'daily_stock', 'one_time_global'].includes(input.stockType)) throw new Error('Vale tüüp.');
  if (input.stockType === 'fixed_stock' && (!Number.isInteger(input.fixedStockRemaining) || Number(input.fixedStockRemaining) < 0)) throw new Error('Kogus peab olema vähemalt 0.');
  if (input.stockType === 'daily_stock' && (!Number.isInteger(input.dailyStockLimit) || Number(input.dailyStockLimit) < 1)) throw new Error('Päevane kogus peab olema vähemalt 1.');
  // Availability dates are compared as text against app dates, so anything but
  // a real YYYY-MM-DD date would hide or show the item on the wrong days.
  const from = input.availableFrom || null;
  const until = input.availableUntil || null;
  if ((from && !isCalendarDate(from)) || (until && !isCalendarDate(until))) throw new Error('Kuupäev peab olema kujul AAAA-KK-PP.');
  if (from && until && from > until) throw new Error('Saadavuse algus ei saa olla hiljem kui lõpp.');
  const weekdays = input.availableWeekdays?.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7) ?? [];
  return { title, description, weekdays };
}

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function purchaseDate(row: { purchasedAt: string; metadataJson: string | null }) {
  if (row.metadataJson) {
    try {
      const metadata = JSON.parse(row.metadataJson) as { date?: unknown };
      if (typeof metadata.date === 'string') return metadata.date;
    } catch {
      // Fall back to the purchase timestamp below.
    }
  }
  return isoToAppDate(row.purchasedAt) ?? '';
}

// Purchases of one item on one app day. The SQL seeks the item through
// idx_store_purchases_item and keeps only rows that can be on that day — a
// stored metadata date equal to it, or (no usable stored date) a purchase time
// inside that day's UTC bracket — so it no longer parses every purchase the
// item ever had. purchaseDate() stays the authoritative per-row check, so the
// count is exactly the previous one. The CASE guards keep a malformed
// metadataJson from making json_extract throw; such a row falls back to its
// purchase time, as purchaseDate() does.
function getDailyUsed(itemId: number, date: string) {
  return getDailyUsedForItems([itemId], date).get(itemId) ?? 0;
}

// getDailyUsed for many items in one query (the parent's store list).
function getDailyUsedForItems(itemIds: readonly number[], date: string): Map<number, number> {
  const used = new Map<number, number>();
  if (itemIds.length === 0) return used;
  const bracket = appDayTextBracket(date, date);
  const rows = db.prepare(`
    SELECT storeItemId, purchasedAt, metadataJson FROM store_purchases
    WHERE storeItemId IN (${itemIds.map(() => '?').join(', ')})
      AND (
        (CASE WHEN json_valid(metadataJson) AND json_type(metadataJson) = 'object' THEN json_type(metadataJson, '$.date') END) = 'text'
          AND (CASE WHEN json_valid(metadataJson) AND json_type(metadataJson) = 'object' THEN json_extract(metadataJson, '$.date') END) = ?
        OR (CASE WHEN json_valid(metadataJson) AND json_type(metadataJson) = 'object' THEN json_type(metadataJson, '$.date') END) IS NOT 'text'
          AND ((purchasedAt >= ? AND purchasedAt < ?) OR ${notDatePrefixed('purchasedAt')})
      )
  `).all(...itemIds, date, bracket.fromInclusive, bracket.toExclusive) as Array<{ storeItemId: number; purchasedAt: string; metadataJson: string | null }>;
  for (const row of rows) {
    if (purchaseDate(row) === date) used.set(row.storeItemId, (used.get(row.storeItemId) ?? 0) + 1);
  }
  return used;
}

function isHiddenToday(itemId: number, date: string) {
  return Boolean(db.prepare('SELECT id FROM store_item_hidden_dates WHERE storeItemId = ? AND date = ?').get(itemId, date));
}

function oneTimeBought(itemId: number) {
  return Boolean(db.prepare('SELECT id FROM store_purchases WHERE storeItemId = ? LIMIT 1').get(itemId));
}

// What a whole list needs per item, read in two queries instead of one or two
// per item (audit 4.12 P3): the items hidden on `date` and the one-time items
// that have been bought.
type StoreListContext = { hidden: Set<number>; boughtOnce: Set<number> };

function storeListContext(date: string): StoreListContext {
  const hidden = db.prepare('SELECT storeItemId FROM store_item_hidden_dates WHERE date = ?').all(date) as Array<{ storeItemId: number }>;
  const bought = db.prepare(`
    SELECT DISTINCT p.storeItemId FROM store_items i JOIN store_purchases p ON p.storeItemId = i.id
    WHERE i.stockType = 'one_time_global'
  `).all() as Array<{ storeItemId: number }>;
  return { hidden: new Set(hidden.map((row) => row.storeItemId)), boughtOnce: new Set(bought.map((row) => row.storeItemId)) };
}

function itemVisibleToLearner(item: StoreItemRow, learner: Learner) {
  return item.visibility === 'both' || item.visibility === learner;
}

function itemState(item: StoreItemRow, learner: Learner, balance: number, date: string, list?: StoreListContext): StoreChildItem {
  const hidden = list ? list.hidden.has(item.id) : isHiddenToday(item.id, date);
  const bought = () => (list ? list.boughtOnce.has(item.id) : oneTimeBought(item.id));
  const todayWeekday = weekdayForDate(date);
  const weekdays = parseWeekdays(item.availableWeekdaysJson);
  const missingStars = Math.max(0, item.price - balance);
  let dailyRemaining: number | null = null;
  let state: StoreItemState = 'available';
  let stateLabel = 'Osta';

  if (!itemVisibleToLearner(item, learner) || !item.isActive || item.deletedAt || hidden) {
    state = 'expired';
    stateLabel = 'Pole saadaval';
  } else if (item.availableFrom && item.availableFrom > date) {
    state = 'not_available_yet';
    stateLabel = `Saadaval alates: ${formatDate(item.availableFrom)}`;
  } else if (item.availableUntil && item.availableUntil < date) {
    state = 'expired';
    stateLabel = 'Pole saadaval';
  } else if (weekdays.length > 0 && !weekdays.includes(todayWeekday)) {
    state = 'not_available_today';
    stateLabel = `Saadaval: ${nextWeekdayLabel(weekdays, todayWeekday)}`;
  } else if (item.stockType === 'fixed_stock' && (item.fixedStockRemaining ?? 0) <= 0) {
    state = 'out_of_stock';
    stateLabel = 'Otsas';
  } else if (item.stockType === 'daily_stock') {
    dailyRemaining = Math.max(0, (item.dailyStockLimit ?? 0) - getDailyUsed(item.id, date));
    if (dailyRemaining <= 0) {
      state = 'daily_limit_reached';
      stateLabel = 'Täna otsas · Uueneb homme';
    }
  } else if (item.stockType === 'one_time_global' && bought()) {
    state = 'already_bought';
    stateLabel = 'Ostetud';
  }

  if (state === 'available' && missingStars > 0) {
    state = 'not_enough_stars';
    stateLabel = `Puudu: ${formatStars(missingStars)} ⭐`;
  }

  return { ...item, state, stateLabel, canBuy: state === 'available', missingStars, dailyRemaining };
}

function activeChildItems(learner: Learner, list: StoreListContext) {
  const rows = db.prepare('SELECT * FROM store_items WHERE deletedAt IS NULL AND isActive = 1 ORDER BY createdAt DESC').all() as StoreItemRow[];
  return rows.filter((item) => itemVisibleToLearner(item, learner) && !list.hidden.has(item.id));
}

export function getChildStore(learner: Learner, date = todayDateString()) {
  const balance = getBalance(learner);
  const list = storeListContext(date);
  const items = activeChildItems(learner, list).map((item) => itemState(item, learner, balance, date, list));
  const purchases = db.prepare('SELECT * FROM store_purchases WHERE learner = ? ORDER BY purchasedAt DESC LIMIT 10').all(learner) as StorePurchase[];
  // The freeze is a built-in item rather than a parent-authored row: it carries
  // behaviour, so it must not be renameable or deletable from the parent area.
  return { learner, balance, items, purchases, streakFreeze: getStreakFreezeState(learner, date), albumEnabled: isStickerAlbumEnabled(learner) };
}

export function createStoreItem(input: {
  title: string;
  description?: string | null;
  price: number;
  visibility: StoreVisibility;
  stockType: StoreStockType;
  fixedStockRemaining?: number | null;
  dailyStockLimit?: number | null;
  availableFrom?: string | null;
  availableUntil?: string | null;
  availableWeekdays?: number[];
  isActive?: boolean;
}) {
  const clean = validateItemInput(input);
  const now = nowIso();
  const result = db.prepare(`
    INSERT INTO store_items (title, description, price, visibility, stockType, fixedStockRemaining, dailyStockLimit, availableFrom, availableUntil, availableWeekdaysJson, isActive, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    clean.title,
    clean.description || null,
    input.price,
    input.visibility,
    input.stockType,
    input.stockType === 'fixed_stock' ? input.fixedStockRemaining : null,
    input.stockType === 'daily_stock' ? input.dailyStockLimit : null,
    input.availableFrom || null,
    input.availableUntil || null,
    clean.weekdays.length ? JSON.stringify(clean.weekdays) : null,
    input.isActive === false ? 0 : 1,
    now,
    now
  );
  return result.lastInsertRowid;
}

export function updateStoreItem(id: number, input: Parameters<typeof createStoreItem>[0]) {
  const clean = validateItemInput(input);
  db.prepare(`
    UPDATE store_items
    SET title = ?, description = ?, price = ?, visibility = ?, stockType = ?, fixedStockRemaining = ?, dailyStockLimit = ?, availableFrom = ?, availableUntil = ?, availableWeekdaysJson = ?, isActive = ?, updatedAt = ?
    WHERE id = ? AND deletedAt IS NULL
  `).run(
    clean.title,
    clean.description || null,
    input.price,
    input.visibility,
    input.stockType,
    input.stockType === 'fixed_stock' ? input.fixedStockRemaining : null,
    input.stockType === 'daily_stock' ? input.dailyStockLimit : null,
    input.availableFrom || null,
    input.availableUntil || null,
    clean.weekdays.length ? JSON.stringify(clean.weekdays) : null,
    input.isActive === false ? 0 : 1,
    nowIso(),
    id
  );
}

export function deleteStoreItem(id: number) {
  db.prepare('UPDATE store_items SET deletedAt = ?, updatedAt = ? WHERE id = ? AND deletedAt IS NULL').run(nowIso(), nowIso(), id);
}

export function hideStoreItemToday(id: number, date = todayDateString()) {
  db.prepare('INSERT OR IGNORE INTO store_item_hidden_dates (storeItemId, date, createdAt) VALUES (?, ?, ?)').run(id, date, nowIso());
}

export function showStoreItemToday(id: number, date = todayDateString()) {
  db.prepare('DELETE FROM store_item_hidden_dates WHERE storeItemId = ? AND date = ?').run(id, date);
}

export type StorePurchaseResult = { purchaseId: number; title: string; price: number; balanceAfter: number };

// `clientPurchaseId` is generated by the device once per purchase and resent
// on a retry. A retry after a lost response returns the original purchase
// instead of buying a second time (review C8); the same id used for another
// item or child is refused.
export function purchaseStoreItem(learner: Learner, itemId: number, date = todayDateString(), clientPurchaseId: string | null = null): StorePurchaseResult {
  const buy = db.transaction((): StorePurchaseResult => {
    if (clientPurchaseId) {
      const earlier = db.prepare('SELECT id, storeItemId, learner, titleSnapshot, priceSnapshot, balanceAfterPurchase FROM store_purchases WHERE clientPurchaseId = ?')
        .get(clientPurchaseId) as { id: number; storeItemId: number; learner: string; titleSnapshot: string; priceSnapshot: number; balanceAfterPurchase: number } | undefined;
      if (earlier) {
        if (earlier.storeItemId !== itemId || earlier.learner !== learner) throw new Error('Seda ostu ei saa korrata.');
        return { purchaseId: earlier.id, title: earlier.titleSnapshot, price: earlier.priceSnapshot, balanceAfter: earlier.balanceAfterPurchase };
      }
    }
    const item = db.prepare('SELECT * FROM store_items WHERE id = ? AND deletedAt IS NULL').get(itemId) as StoreItemRow | undefined;
    if (!item) throw new Error('Poe eset ei leitud.');
    const balance = getBalance(learner);
    const state = itemState(item, learner, balance, date);
    if (!state.canBuy) throw new Error(state.stateLabel);
    if (balance < item.price) throw new Error('Tähti ei ole piisavalt.');

    if (item.stockType === 'fixed_stock') {
      const updated = db.prepare('UPDATE store_items SET fixedStockRemaining = fixedStockRemaining - 1, updatedAt = ? WHERE id = ? AND fixedStockRemaining > 0').run(nowIso(), item.id);
      if (updated.changes !== 1) throw new Error('Otsas.');
    }

    // itemState has just counted today's purchases of a daily item and looked
    // for an earlier one of a one-time item, inside this transaction; reuse its
    // answers rather than reading them again.
    if (item.stockType === 'daily_stock' && (state.dailyRemaining ?? 0) <= 0) throw new Error('Täna otsas.');
    if (item.stockType === 'one_time_global' && state.state === 'already_bought') throw new Error('Ostetud.');

    const purchasedAt = nowIso();
    const ledger = db.prepare(`
      INSERT INTO point_ledger (learner, amount, source, sourceId, description, createdAt, metadataJson)
      VALUES (?, ?, 'store_purchase', ?, ?, ?, ?)
    `).run(learner, -item.price, item.id, `Ost: ${item.title}`, purchasedAt, JSON.stringify({ stockType: item.stockType, visibility: item.visibility }));
    const balanceAfter = getBalance(learner);

    const purchase = db.prepare(`
      INSERT INTO store_purchases (storeItemId, learner, titleSnapshot, descriptionSnapshot, priceSnapshot, visibilitySnapshot, stockTypeSnapshot, purchasedAt, ledgerEntryId, balanceAfterPurchase, metadataJson, clientPurchaseId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(item.id, learner, item.title, item.description, item.price, item.visibility, item.stockType, purchasedAt, ledger.lastInsertRowid, balanceAfter, JSON.stringify({ date }), clientPurchaseId);

    db.prepare('UPDATE point_ledger SET sourceId = ? WHERE id = ?').run(purchase.lastInsertRowid, ledger.lastInsertRowid);
    return { purchaseId: Number(purchase.lastInsertRowid), title: item.title, price: item.price, balanceAfter };
  });
  return buy();
}

const ALLATIVE: Record<Learner, string> = { kiur: 'Kiurile', kirsi: 'Kirsile' };
const ABLATIVE: Record<Learner, string> = { kiur: 'Kiurilt', kirsi: 'Kirsilt' };

// Transfers stars from one child to the other: the giver loses them, the
// receiver gains them. Both sides get a matching point_gift ledger entry so the
// move is visible in each child's history.
//
// `clientGiftId` works like a purchase's clientPurchaseId (audit 4.12 #14): the
// device sends the same id again when the child re-taps after a lost response,
// and the gift that already went through is reported instead of a second
// transfer. It is kept in the sent entry's metadata, so no migration is needed;
// gifts are rare, so the lookup by JSON field is cheap.
export function giftPoints(from: Learner, to: Learner, amount: number, clientGiftId: string | null = null) {
  if (from === to) throw new Error('Ei saa iseendale kinkida.');
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Kingitus peab olema vähemalt 1 täht.');
  if (amount > 9999) throw new Error('Kingitus võib olla kuni 9999 tähte.');

  const transfer = db.transaction(() => {
    if (clientGiftId) {
      const earlier = db.prepare(`
        SELECT learner, amount, metadataJson FROM point_ledger
        WHERE source = 'point_gift' AND json_extract(metadataJson, '$.clientGiftId') = ? AND json_extract(metadataJson, '$.direction') = 'sent'
      `).get(clientGiftId) as { learner: string; amount: number; metadataJson: string } | undefined;
      if (earlier) {
        const sentTo = (JSON.parse(earlier.metadataJson) as { to?: string }).to;
        if (earlier.learner !== from || sentTo !== to || earlier.amount !== -amount) throw new Error('Seda kingitust ei saa korrata.');
        return { balance: getBalance(from) };
      }
    }
    if (getBalance(from) < amount) throw new Error('Tähti ei ole piisavalt.');
    const createdAt = nowIso();
    const sent = db.prepare(`
      INSERT INTO point_ledger (learner, amount, source, description, createdAt, metadataJson)
      VALUES (?, ?, 'point_gift', ?, ?, ?)
    `).run(from, -amount, `Kinkisid ${ALLATIVE[to]}`, createdAt, JSON.stringify(clientGiftId ? { direction: 'sent', from, to, clientGiftId } : { direction: 'sent', from, to }));
    db.prepare(`
      INSERT INTO point_ledger (learner, amount, source, description, createdAt, metadataJson)
      VALUES (?, ?, 'point_gift', ?, ?, ?)
    `).run(to, amount, `Kingitus ${ABLATIVE[from]}`, createdAt, JSON.stringify({ direction: 'received', from, to, giftLedgerId: sent.lastInsertRowid }));
    return { balance: getBalance(from) };
  });
  return transfer();
}

export function getParentStoreDashboard(date = todayDateString()) {
  const items = db.prepare('SELECT * FROM store_items WHERE deletedAt IS NULL ORDER BY createdAt DESC').all() as StoreItemRow[];
  const list = storeListContext(date);
  const dailyUsed = getDailyUsedForItems(items.filter((item) => item.stockType === 'daily_stock').map((item) => item.id), date);
  const enriched = items.map((item) => ({
    ...item,
    hiddenToday: list.hidden.has(item.id),
    dailyRemaining: item.stockType === 'daily_stock' ? Math.max(0, (item.dailyStockLimit ?? 0) - (dailyUsed.get(item.id) ?? 0)) : null,
    boughtOnce: item.stockType === 'one_time_global' ? list.boughtOnce.has(item.id) : false
  }));
  const purchases = db.prepare('SELECT * FROM store_purchases ORDER BY purchasedAt DESC LIMIT 100').all() as StorePurchase[];
  return { date, balances: getBalances(), items: enriched, purchases, stickerAlbum: stickerAlbumSwitches() };
}

// Newest first. `limit` -1 means every row (SQLite's "no limit"); `before` is a
// keyset cursor, the (purchasedAt, id) of the last row already shown.
export function getStorePurchaseHistory(options: { limit?: number; before?: { at: string; id: number } | null } = {}) {
  const before = options.before ?? null;
  return db.prepare(`
    SELECT * FROM store_purchases
    WHERE (? IS NULL OR purchasedAt < ? OR (purchasedAt = ? AND id < ?))
    ORDER BY purchasedAt DESC, id DESC
    LIMIT ?
  `).all(before?.at ?? null, before?.at ?? null, before?.at ?? null, before?.id ?? 0, options.limit ?? -1) as StorePurchase[];
}
