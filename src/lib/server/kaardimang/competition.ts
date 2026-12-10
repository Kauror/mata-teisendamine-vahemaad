import db from '@/lib/db';
import { addAppDays, isoToAppDate, todayDateString } from '@/lib/appDate';
import { nowIso } from '@/lib/tasks';
import { findView, LEVELS, type LevelId } from '@/content/kaardimang/regions';
import {
  COUNTED_ROUNDS_PER_DAY,
  daysLeft,
  daysLeftEt,
  DEFAULT_LEVELS,
  DEFAULT_REWARDS,
  isChildPlayer,
  isNoticeKind,
  LAST_DAYS_NOTICE_DAYS,
  PLAYER_NAMES,
  PLAYERS,
  rankStandings,
  RESULTS_NOTICE_DAYS,
  type KaardimangPlayer,
  type StandingRow
} from '@/lib/kaardimang/competition';
import type { KaardimangNotice } from '@/lib/kaardimang/api';

// The family competition on the server (backlog KM-02): player levels, the
// one open competition, its standings, and the prizes when it ends. A
// competition ends by itself after its last app day; every read that could
// show it settles it first, so the prizes are paid exactly once
// (kaardimang_awards is the idempotency anchor), like the monthly prize.

export type CompetitionRow = {
  id: number;
  title: string;
  viewsJson: string;
  startDate: string;
  endDate: string;
  rewardsJson: string;
  status: 'active' | 'ended' | 'cancelled';
  createdAt: string;
  endedAt: string | null;
  resultsJson: string | null;
};

export type CompetitionView = {
  id: number;
  title: string;
  views: string[];
  startDate: string;
  endDate: string;
  rewards: [number, number, number];
  status: 'active' | 'ended' | 'cancelled';
  standings: StandingRow[];
};

export class CompetitionError extends Error {}

export const MAX_COMPETITION_DAYS = 60;
const TITLE_PATTERN = /^[\p{L}\p{N} ,.!?'’()«»„“-]{1,60}$/u;

/* --------------------------------------------------------------- levels */

export function playerLevel(player: KaardimangPlayer): LevelId {
  const row = db.prepare('SELECT level FROM kaardimang_player_settings WHERE player = ?').get(player) as { level: LevelId } | undefined;
  return row?.level ?? DEFAULT_LEVELS[player];
}

export function playerLevels(): Record<KaardimangPlayer, LevelId> {
  return Object.fromEntries(PLAYERS.map((player) => [player, playerLevel(player)])) as Record<KaardimangPlayer, LevelId>;
}

export function setPlayerLevel(player: KaardimangPlayer, level: unknown): Record<KaardimangPlayer, LevelId> {
  const found = LEVELS.find((item) => item.id === level)?.id;
  if (!found) throw new CompetitionError('Sellist raskusastet ei ole.');
  db.prepare(`
    INSERT INTO kaardimang_player_settings (player, level, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(player) DO UPDATE SET level = excluded.level, updatedAt = excluded.updatedAt
  `).run(player, found, nowIso());
  return playerLevels();
}

/* ------------------------------------------------------------ standings */

// Every player's learned places in one query, not one per player (audit 4.12 P3:
// the parent's competition list builds standings for each competition).
function learnedTotals(): Map<string, number> {
  const rows = db.prepare('SELECT learner, COUNT(*) AS count FROM kaardimang_target_stats WHERE learnedAt IS NOT NULL GROUP BY learner').all() as Array<{ learner: string; count: number }>;
  return new Map(rows.map((row) => [row.learner, row.count]));
}

export function standingsFor(competitionId: number): StandingRow[] {
  const sums = db.prepare(`
    SELECT player, SUM(points + speedBonus) AS points, SUM(newlyLearned) AS newlyLearned
    FROM kaardimang_points WHERE competitionId = ? GROUP BY player
  `).all(competitionId) as Array<{ player: KaardimangPlayer; points: number; newlyLearned: number }>;
  const learned = learnedTotals();
  return rankStandings(PLAYERS.map((player) => {
    const row = sums.find((item) => item.player === player);
    return { player, points: row?.points ?? 0, newlyLearned: row?.newlyLearned ?? 0, learnedTotal: learned.get(player) ?? 0 };
  }));
}

function toView(row: CompetitionRow): CompetitionView {
  const standings = row.status !== 'active' && row.resultsJson ? JSON.parse(row.resultsJson) as StandingRow[] : standingsFor(row.id);
  return {
    id: row.id,
    title: row.title,
    views: JSON.parse(row.viewsJson) as string[],
    startDate: row.startDate,
    endDate: row.endDate,
    rewards: JSON.parse(row.rewardsJson) as [number, number, number],
    status: row.status,
    standings
  };
}

/* --------------------------------------------------------------- ending */

// Ends a competition: freezes the table and gives places 1–3 their medal and,
// for a child, the stars set for that place. Stars follow the actual place, so
// a parent on the podium does not move a child up. Players tied on a place
// share it, and each gets that place's prize.
function settle(row: CompetitionRow, endedAt: string) {
  const standings = standingsFor(row.id);
  const rewards = JSON.parse(row.rewardsJson) as [number, number, number];
  db.prepare("UPDATE kaardimang_competitions SET status = 'ended', endedAt = ?, resultsJson = ? WHERE id = ? AND status = 'active'").run(endedAt, JSON.stringify(standings), row.id);
  for (const standing of standings) {
    if (standing.rank > 3 || standing.points <= 0) continue;
    const exists = db.prepare('SELECT 1 FROM kaardimang_awards WHERE competitionId = ? AND player = ?').get(row.id, standing.player);
    if (exists) continue;
    const stars = isChildPlayer(standing.player) ? rewards[standing.rank - 1] : 0;
    let ledgerEntryId: number | null = null;
    if (stars > 0) {
      ledgerEntryId = Number(db.prepare(`
        INSERT INTO point_ledger (learner, amount, source, sourceId, description, createdAt, metadataJson)
        VALUES (?, ?, 'kaardimang_prize', ?, ?, ?, ?)
      `).run(standing.player, stars, row.id, `Kaardimängu võistlus „${row.title}“: ${standing.rank}. koht`, endedAt,
        JSON.stringify({ competitionId: row.id, place: standing.rank, points: standing.points })).lastInsertRowid);
    }
    db.prepare(`
      INSERT INTO kaardimang_awards (competitionId, player, place, points, stars, ledgerEntryId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(row.id, standing.player, standing.rank, standing.points, stars, ledgerEntryId, endedAt);
  }
}

// A competition whose last day has passed ends now.
export function settleEndedCompetitions(today = todayDateString()) {
  const due = db.prepare("SELECT * FROM kaardimang_competitions WHERE status = 'active' AND endDate < ?").all(today) as CompetitionRow[];
  if (!due.length) return;
  db.transaction(() => { for (const row of due) settle(row, nowIso()); }).immediate();
}

/* ---------------------------------------------------------------- reads */

export function activeCompetitionRow(today = todayDateString()): CompetitionRow | null {
  settleEndedCompetitions(today);
  return (db.prepare("SELECT * FROM kaardimang_competitions WHERE status = 'active'").get() as CompetitionRow | undefined) ?? null;
}

export function activeCompetition(today = todayDateString()): CompetitionView | null {
  const row = activeCompetitionRow(today);
  return row ? toView(row) : null;
}

// For the home page: the open competition, or the one that ended in the last week.
export function homeCompetition(today = todayDateString()): (CompetitionView & { justEnded: boolean }) | null {
  const active = activeCompetitionRow(today);
  if (active) return { ...toView(active), justEnded: false };
  const recent = db.prepare("SELECT * FROM kaardimang_competitions WHERE status = 'ended' AND endDate >= ? ORDER BY endDate DESC, id DESC LIMIT 1").get(addAppDays(today, -7)) as CompetitionRow | undefined;
  return recent ? { ...toView(recent), justEnded: true } : null;
}

export function competitionHistory(limit = 10): CompetitionView[] {
  return competitionHistoryRows(limit).map(toView);
}

// The newest competitions, newest first, after settling any that have ended.
export function competitionHistoryRows(limit = 10): CompetitionRow[] {
  settleEndedCompetitions();
  return db.prepare('SELECT * FROM kaardimang_competitions ORDER BY id DESC LIMIT ?').all(limit) as CompetitionRow[];
}

export function countedRoundsToday(player: KaardimangPlayer, competitionId: number, today = todayDateString()): number {
  return (db.prepare('SELECT COUNT(*) AS count FROM kaardimang_rounds WHERE learner = ? AND competitionId = ? AND playDate = ?').get(player, competitionId, today) as { count: number }).count;
}

export type PlayerMedal = { competitionId: number; title: string; place: 1 | 2 | 3; stars: number; endDate: string };

export function medalsOf(player: KaardimangPlayer): PlayerMedal[] {
  settleEndedCompetitions();
  return db.prepare(`
    SELECT a.competitionId, c.title, a.place, a.stars, c.endDate
    FROM kaardimang_awards a JOIN kaardimang_competitions c ON c.id = a.competitionId
    WHERE a.player = ? ORDER BY c.endDate DESC, a.competitionId DESC
  `).all(player) as PlayerMedal[];
}

/* -------------------------------------------------------------- notices */

function noticeSeen(competitionId: number, player: KaardimangPlayer, kind: KaardimangNotice['kind']): boolean {
  return Boolean(db.prepare('SELECT 1 FROM kaardimang_notices WHERE competitionId = ? AND player = ? AND kind = ?').get(competitionId, player, kind));
}

function myRow(standings: StandingRow[], player: KaardimangPlayer): StandingRow {
  return standings.find((row) => row.player === player) ?? { player, points: 0, newlyLearned: 0, learnedTotal: 0, rank: PLAYERS.length };
}

// The one-shot notices this player still has to see, in the order to show
// them: first the results of the latest competition that ended in the last
// two weeks (with prizes; a cancelled one announces nothing, and so does one
// nobody scored in), then the reminder once the open competition is in its
// last days. Each is listed until the player dismisses it (markNoticeSeen).
export function pendingNotices(player: KaardimangPlayer, today = todayDateString()): KaardimangNotice[] {
  const notices: KaardimangNotice[] = [];
  const active = activeCompetitionRow(today);
  const recent = (db.prepare("SELECT * FROM kaardimang_competitions WHERE status = 'ended' AND endedAt IS NOT NULL AND resultsJson IS NOT NULL ORDER BY endedAt DESC, id DESC").all() as CompetitionRow[])
    .filter((row) => (isoToAppDate(row.endedAt ?? '') ?? '') >= addAppDays(today, -RESULTS_NOTICE_DAYS))
    .map((row) => ({ row, standings: JSON.parse(row.resultsJson!) as StandingRow[] }))
    .find(({ standings }) => standings.some((item) => item.points > 0));
  if (recent && !noticeSeen(recent.row.id, player, 'results')) {
    const me = myRow(recent.standings, player);
    const award = db.prepare('SELECT stars FROM kaardimang_awards WHERE competitionId = ? AND player = ?').get(recent.row.id, player) as { stars: number } | undefined;
    notices.push({ kind: 'results', competitionId: recent.row.id, title: recent.row.title, endDate: recent.row.endDate, standings: recent.standings, me: { rank: me.rank, points: me.points, stars: award?.stars ?? 0 } });
  }
  if (active && daysLeft(today, active.endDate) <= LAST_DAYS_NOTICE_DAYS && !noticeSeen(active.id, player, 'last_days')) {
    const me = myRow(standingsFor(active.id), player);
    notices.push({ kind: 'last_days', competitionId: active.id, title: active.title, endDate: active.endDate, daysLeftEt: daysLeftEt(today, active.endDate), me: { rank: me.rank, points: me.points } });
  }
  return notices;
}

// The player closed a notice: it is not shown again, on any device.
export function markNoticeSeen(player: KaardimangPlayer, competitionId: unknown, kind: unknown): void {
  if (!isNoticeKind(kind)) throw new CompetitionError('Sellist teadet ei ole.');
  const row = typeof competitionId === 'number' && Number.isInteger(competitionId)
    ? db.prepare('SELECT id FROM kaardimang_competitions WHERE id = ?').get(competitionId) as { id: number } | undefined
    : undefined;
  if (!row) throw new CompetitionError('Seda võistlust ei ole.');
  db.prepare('INSERT OR IGNORE INTO kaardimang_notices (competitionId, player, kind, seenAt) VALUES (?, ?, ?, ?)').run(row.id, player, kind, nowIso());
}

/* -------------------------------------------------------- parent writes */

function cleanViews(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 40) throw new CompetitionError('Vali vähemalt üks kaart.');
  const views = [...new Set(value)];
  if (!views.every((id) => typeof id === 'string' && findView(id))) throw new CompetitionError('Sellist kaarti ei ole.');
  return views as string[];
}

function cleanDays(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_COMPETITION_DAYS) throw new CompetitionError(`Päevi peab olema 1–${MAX_COMPETITION_DAYS}.`);
  return value;
}

function cleanRewards(value: unknown): [number, number, number] {
  if (value === undefined || value === null) return DEFAULT_REWARDS;
  if (!Array.isArray(value) || value.length !== 3 || !value.every((stars) => typeof stars === 'number' && Number.isInteger(stars) && stars >= 0 && stars <= 200)) {
    throw new CompetitionError('Auhinnad peavad olema 0–200 tähte.');
  }
  return value as [number, number, number];
}

export function createCompetition(input: { title: unknown; views: unknown; days: unknown; rewards?: unknown }, today = todayDateString()): CompetitionView {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!TITLE_PATTERN.test(title)) throw new CompetitionError('Anna võistlusele nimi (kuni 60 märki).');
  const views = cleanViews(input.views);
  const days = cleanDays(input.days);
  const rewards = cleanRewards(input.rewards);
  return db.transaction(() => {
    if (activeCompetitionRow(today)) throw new CompetitionError('Üks võistlus juba käib. Lõpeta see enne uue alustamist.');
    const id = Number(db.prepare(`
      INSERT INTO kaardimang_competitions (title, viewsJson, startDate, endDate, rewardsJson, status, createdAt)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `).run(title, JSON.stringify(views), today, addAppDays(today, days - 1), JSON.stringify(rewards), nowIso()).lastInsertRowid);
    return toView(db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(id) as CompetitionRow);
  }).immediate();
}

function loadActive(id: unknown): CompetitionRow {
  const row = typeof id === 'number' ? db.prepare("SELECT * FROM kaardimang_competitions WHERE id = ? AND status = 'active'").get(id) as CompetitionRow | undefined : undefined;
  if (!row) throw new CompetitionError('Seda võistlust ei käi.');
  return row;
}

export function endCompetitionNow(id: unknown): CompetitionView {
  return db.transaction(() => {
    const row = loadActive(id);
    settle(row, nowIso());
    return toView(db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(row.id) as CompetitionRow);
  }).immediate();
}

// Cancel (Kaur, 23.10): the competition stops now, its table is kept and
// shown as cancelled, and nobody gets a medal or stars.
export function cancelCompetition(id: unknown): CompetitionView {
  return db.transaction(() => {
    const row = loadActive(id);
    db.prepare("UPDATE kaardimang_competitions SET status = 'cancelled', endedAt = ?, resultsJson = ? WHERE id = ? AND status = 'active'")
      .run(nowIso(), JSON.stringify(standingsFor(row.id)), row.id);
    return toView(db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(row.id) as CompetitionRow);
  }).immediate();
}

// Delete fully: as if the competition never happened. Its points go, its
// rounds stay as ordinary practice, and what the players learned stays learned.
// A competition that paid prizes cannot be deleted: its stars are spent money.
export function deleteCompetition(id: unknown): void {
  db.transaction(() => {
    const row = typeof id === 'number' ? db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(id) as CompetitionRow | undefined : undefined;
    if (!row) throw new CompetitionError('Seda võistlust ei ole.');
    if (row.status === 'ended') throw new CompetitionError('Lõppenud võistlust ei saa kustutada: auhinnad on juba jagatud.');
    db.prepare('DELETE FROM kaardimang_points WHERE competitionId = ?').run(row.id);
    db.prepare('DELETE FROM kaardimang_notices WHERE competitionId = ?').run(row.id);
    db.prepare('UPDATE kaardimang_rounds SET competitionId = NULL WHERE competitionId = ?').run(row.id);
    db.prepare('DELETE FROM kaardimang_competitions WHERE id = ?').run(row.id);
  }).immediate();
}

export function extendCompetition(id: unknown, days: unknown, today = todayDateString()): CompetitionView {
  const extra = cleanDays(days);
  return db.transaction(() => {
    const row = loadActive(id);
    const endDate = addAppDays(row.endDate < today ? today : row.endDate, extra);
    db.prepare('UPDATE kaardimang_competitions SET endDate = ? WHERE id = ?').run(endDate, row.id);
    // The last days moved: the reminder comes again when they arrive.
    db.prepare("DELETE FROM kaardimang_notices WHERE competitionId = ? AND kind = 'last_days'").run(row.id);
    return toView(db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(row.id) as CompetitionRow);
  }).immediate();
}

export { COUNTED_ROUNDS_PER_DAY, PLAYER_NAMES };
