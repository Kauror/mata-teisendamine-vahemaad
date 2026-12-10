import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import db from '@/lib/db';
import { nowIso } from '@/lib/tasks';
import { CATALOG, nameOf, quizCapital, viewCountries } from '@/content/kaardimang/catalog';
import { COUNTIES, DATA_VERSION, dataVersionOf, findView, LEVELS, MAP_VIEWS, mapPath, WORLD_SETS, type LevelId, type WorldSetId } from '@/content/kaardimang/regions';
import type { MapViewData } from '@/content/kaardimang/types';
import {
  ANSWER_ID_PATTERN,
  buildRound,
  gradeAnswer,
  toClientQuestion,
  type ClientQuestion,
  type FrozenQuestion,
  type QuestionState,
  type RoundState,
  type TargetStat,
  type ViewGeometry
} from '@/lib/kaardimang/engine';
import type { AnswerResponse, CompetitionSummary, KaardimangErrorCode, KaardimangScope, OverviewResponse, ParentChildProgress, ParentKaardimangResponse, RoundSummary, RoundView, ShownResponse } from '@/lib/kaardimang/api';
import { CHILD_PLAYERS, daysLeftEt, masteryOf, PLAYER_NAMES, scoreAnswer, viewOpen, type KaardimangPlayer, type Mastery } from '@/lib/kaardimang/competition';
import { todayDateString } from '@/lib/appDate';
import { seededRng } from '@/lib/random';
import { kaardimangAchievements } from '@/lib/server/kaardimang/achievements';
import { activeCompetitionRow, COUNTED_ROUNDS_PER_DAY, countedRoundsToday, medalsOf, pendingNotices, playerLevel, standingsFor, type CompetitionRow } from '@/lib/server/kaardimang/competition';

// Kaardimäng rounds on the server. A round is frozen when it starts
// (questions, options, keys, data version) and then only moves forward one
// answer at a time. Every write is idempotent by actionId and guarded by the
// revision. A round may count for the family competition (its points go to
// kaardimang_points); stars come only from a finished competition's prizes
// (competition.ts). Nothing here touches attempts, history or the textbook.

export type KaardimangLearner = KaardimangPlayer | 'preview';
export type KaardimangContext = { scope: KaardimangScope; learner: KaardimangLearner };

export class KaardimangApiError extends Error {
  constructor(readonly code: KaardimangErrorCode, message: string, readonly round?: RoundView) {
    super(message);
  }
}

type RoundRow = {
  id: string;
  learner: string;
  viewId: string;
  setId: string | null;
  level: LevelId;
  dataVersion: string;
  status: 'active' | 'completed' | 'abandoned';
  stateJson: string;
  revision: number;
  startActionId: string;
  lastActionId: string | null;
  lastResultJson: string | null;
  correct: number;
  firstTryCorrect: number;
  total: number;
  startedAt: string;
  competitionId: number | null;
  playDate: string | null;
};

const geometryCache = new Map<string, ViewGeometry | null>();

// The view's own map file, for the "Vihje: … asub kaardi idaosas" hints.
function viewGeometry(viewId: string): ViewGeometry | null {
  if (!geometryCache.has(viewId)) {
    try {
      const file = path.join(process.cwd(), 'public', ...mapPath(viewId).split('/'));
      const data = JSON.parse(readFileSync(file, 'utf8')) as MapViewData;
      geometryCache.set(viewId, { width: data.width, height: data.height, labels: data.labels, markers: data.markers });
    } catch {
      geometryCache.set(viewId, null);
    }
  }
  return geometryCache.get(viewId)!;
}

function loadStats(learner: KaardimangLearner): Map<string, TargetStat> {
  const rows = db.prepare('SELECT targetKey, seen, firstTryCorrect, missCount FROM kaardimang_target_stats WHERE learner = ?').all(learner) as Array<TargetStat & { targetKey: string }>;
  return new Map(rows.map((row) => [row.targetKey, row]));
}

// Countries (Eesti: counties) in the view's set that the learner has met in any question.
function practicedIn(viewId: string, stats: Map<string, TargetStat>): [number, number] {
  const view = findView(viewId);
  if (!view) return [0, 0];
  if (view.kind === 'estonia') {
    const seen = COUNTIES.filter((county) => (stats.get(`county:${county.id}`)?.seen ?? 0) + (stats.get(`countyCentre:${county.id}`)?.seen ?? 0) > 0);
    return [seen.length, COUNTIES.length];
  }
  const countries = view.kind === 'world'
    ? CATALOG.countries.filter((country) => country.target && (country.tappableIn ?? []).includes('world'))
    : viewCountries(view);
  const seen = countries.filter((country) => (stats.get(`country:${country.id}`)?.seen ?? 0) + (stats.get(`capital:${country.id}`)?.seen ?? 0) > 0);
  return [seen.length, countries.length];
}

function summaryOf(row: RoundRow, state: RoundState): RoundSummary {
  const [practiced, practicedOf] = practicedIn(row.viewId, loadStats(row.learner as KaardimangLearner));
  const review = state.questions
    .filter((question, index) => state.states[index].attempts > 0)
    .map((question) => nameOf(question.targetId));
  return {
    correct: row.correct,
    firstTryCorrect: row.firstTryCorrect,
    total: row.total,
    practiced,
    practicedOf,
    reviewNames: [...new Set(review)]
  };
}

// A button option's id as the client sees it: opaque and different in every
// round, so a "which country is highlighted" question (whose highlighted shape
// is the answer) or a capital question (whose capital ids start with the
// country's) cannot be answered by reading ids out of the response (B5).
function optionToken(salt: string, question: FrozenQuestion, optionId: string) {
  return `o${createHmac('sha256', salt).update(`${question.id}:${optionId}`).digest('hex').slice(0, 16)}`;
}

function clientQuestion(state: RoundState, index: number): ClientQuestion {
  const question = state.questions[index];
  const questionState: QuestionState = state.states[index];
  const view = toClientQuestion(question, questionState);
  const salt = state.optionSalt;
  if (!salt || !question.options) return view;
  const optionIds = new Set(question.options.map((option) => option.id));
  const token = (id: string) => optionToken(salt, question, id);
  return {
    ...view,
    options: question.options.map((option) => ({ id: token(option.id), label: option.label })),
    state: { ...view.state, removedOptionIds: questionState.removedOptionIds.map(token) },
    correctOptionId: view.correctOptionId ? token(view.correctOptionId) : null,
    wrongOptionIds: questionState.wrongIds.filter((id) => optionIds.has(id)).map(token)
  };
}

// The place id behind a button token; undefined for a token of no option.
function optionIdForToken(state: RoundState, question: FrozenQuestion, answerId: string) {
  if (!state.optionSalt || !question.options) return answerId;
  return question.options.find((option) => optionToken(state.optionSalt!, question, option.id) === answerId)?.id;
}

// Test-only: the token the client would send for a place id.
export function optionTokenForTests(roundId: string, questionIndex: number, optionId: string) {
  const row = db.prepare('SELECT stateJson FROM kaardimang_rounds WHERE id = ?').get(roundId) as { stateJson: string };
  const state = JSON.parse(row.stateJson) as RoundState;
  const question = state.questions[questionIndex];
  if (!question || !state.optionSalt || !question.options?.some((option) => option.id === optionId)) return optionId;
  return optionToken(state.optionSalt, question, optionId);
}

// What the client may see of a question. A server-timed round (a counted
// competition round, audit 4.12 #13) shows the answered questions and the
// current one only once …/shown has handed it out (and started its clock);
// the ones after it stay on the server until then. A finished round shows all.
function questionVisible(row: RoundRow, state: RoundState, index: number) {
  if (!state.serverTimed || row.status === 'completed' || index < state.cursor) return true;
  return index === state.cursor && row.status === 'active' && Boolean(state.states[index]?.shownAt);
}

function toView(row: RoundRow): RoundView {
  const state = JSON.parse(row.stateJson) as RoundState;
  const visible = state.questions.map((_, index) => index).filter((index) => questionVisible(row, state, index));
  return {
    roundId: row.id,
    viewId: row.viewId,
    setId: row.setId as WorldSetId | null,
    level: row.level,
    dataVersion: row.dataVersion,
    status: row.status,
    revision: row.revision,
    cursor: state.cursor,
    total: state.questions.length,
    questions: visible.map((index) => clientQuestion(state, index)),
    summary: row.status === 'completed' ? summaryOf(row, state) : null,
    competition: row.competitionId === null ? null : roundCompetition(row)
  };
}

function roundCompetition(row: RoundRow): RoundView['competition'] {
  const competition = db.prepare('SELECT title FROM kaardimang_competitions WHERE id = ?').get(row.competitionId) as { title: string } | undefined;
  const points = (db.prepare('SELECT COALESCE(SUM(points + speedBonus), 0) AS points FROM kaardimang_points WHERE roundId = ?').get(row.id) as { points: number }).points;
  return competition ? { id: row.competitionId!, title: competition.title, points } : null;
}

// The parent area's view of any competition (no player's own counters).
export function competitionSummaryFor(id: number, today = todayDateString()): CompetitionSummary {
  const row = db.prepare('SELECT * FROM kaardimang_competitions WHERE id = ?').get(id) as CompetitionRow | undefined;
  if (!row) throw new KaardimangApiError('not_found', 'Võistlust ei leitud.');
  return parentCompetitionSummary(row, today);
}

// The parent's view of one competition row. A finished competition shows the
// standings frozen into resultsJson when it ended; only an open one (or an old
// finished one without stored results) works its standings out from the points.
export function parentCompetitionSummary(row: CompetitionRow, today = todayDateString()): CompetitionSummary {
  const stored = row.status !== 'active' && row.resultsJson ? JSON.parse(row.resultsJson) as CompetitionSummary['standings'] : null;
  return competitionSummary(row, 'preview', today, stored);
}

function competitionSummary(
  row: CompetitionRow,
  learner: KaardimangLearner,
  today: string,
  storedStandings: CompetitionSummary['standings'] | null = null
): CompetitionSummary {
  return {
    id: row.id,
    title: row.title,
    views: JSON.parse(row.viewsJson) as string[],
    startDate: row.startDate,
    endDate: row.endDate,
    rewards: JSON.parse(row.rewardsJson) as [number, number, number],
    status: row.status,
    daysLeftEt: daysLeftEt(today, row.endDate),
    standings: storedStandings ?? standingsFor(row.id),
    countedLeftToday: learner === 'preview' ? null : Math.max(0, COUNTED_ROUNDS_PER_DAY - countedRoundsToday(learner, row.id, today))
  };
}

function loadRow(context: KaardimangContext, roundId: string): RoundRow {
  const row = db.prepare('SELECT * FROM kaardimang_rounds WHERE id = ? AND learner = ?').get(roundId, context.learner) as RoundRow | undefined;
  if (!row) throw new KaardimangApiError('not_found', 'Mänguvooru ei leitud.');
  return row;
}

export function getOverview(context: KaardimangContext): OverviewResponse {
  const active = db.prepare("SELECT * FROM kaardimang_rounds WHERE learner = ? AND status = 'active'").get(context.learner) as RoundRow | undefined;
  const stats = loadStats(context.learner);
  const practiced: OverviewResponse['practiced'] = {};
  for (const view of MAP_VIEWS) if (view.kind === 'part' || view.kind === 'subregion' || view.kind === 'estonia') practiced[view.id] = practicedIn(view.id, stats);
  let activeRound: OverviewResponse['activeRound'] = null;
  if (active) {
    const state = JSON.parse(active.stateJson) as RoundState;
    activeRound = { roundId: active.id, viewId: active.viewId, setId: active.setId as WorldSetId | null, level: active.level, answered: state.cursor, total: active.total };
  }
  const today = todayDateString();
  const competition = activeCompetitionRow(today);
  const player = context.learner === 'preview' ? null : context.learner;
  return {
    scope: context.scope,
    activeRound,
    practiced,
    player,
    level: player ? playerLevel(player) : null,
    competition: competition ? competitionSummary(competition, context.learner, today) : null,
    medals: player ? medalsOf(player) : [],
    achievements: player ? kaardimangAchievements(player, today) : [],
    notices: player ? pendingNotices(player, today) : []
  };
}

export function getRound(context: KaardimangContext, roundId: string): RoundView {
  return toView(loadRow(context, roundId));
}

// Starts a new round; a round still open for this learner is set aside
// ("abandoned") — one map game at a time. Repeating the same actionId returns
// the round it already started.
export function startRound(context: KaardimangContext, input: { actionId: string; viewId: unknown; setId: unknown; level: unknown }): RoundView {
  const view = typeof input.viewId === 'string' ? findView(input.viewId) : undefined;
  if (!view) throw new KaardimangApiError('invalid_request', 'Sellist kaarti ei ole.');
  // A player plays at the level the parent set; the preview picks freely.
  const level = context.learner === 'preview' ? LEVELS.find((item) => item.id === input.level)?.id : playerLevel(context.learner);
  if (!level) throw new KaardimangApiError('invalid_request', 'Sellist raskusastet ei ole.');
  let setId: WorldSetId | null = null;
  if (view.kind === 'world') {
    setId = WORLD_SETS.find((item) => item.id === input.setId)?.id ?? null;
    if (!setId) throw new KaardimangApiError('invalid_request', 'Vali, mida maailmakaardil harjutad.');
  } else if (input.setId !== null && input.setId !== undefined) {
    throw new KaardimangApiError('invalid_request', 'Sellel kaardil ei ole valikut.');
  }

  return db.transaction(() => {
    const repeated = db.prepare('SELECT * FROM kaardimang_rounds WHERE learner = ? AND startActionId = ?').get(context.learner, input.actionId) as RoundRow | undefined;
    if (repeated) return toView(repeated);
    // While a competition runs, a player plays only its maps (the preview plays anything).
    const open = context.learner === 'preview' ? null : activeCompetitionRow(todayDateString());
    if (open && !viewOpen(JSON.parse(open.viewsJson) as string[], view.id)) {
      throw new KaardimangApiError('forbidden', 'Võistluse ajal on lahti ainult võistluse kaardid.');
    }
    const now = nowIso();
    db.prepare("UPDATE kaardimang_rounds SET status = 'abandoned', updatedAt = ? WHERE learner = ? AND status = 'active'").run(now, context.learner);
    // The first rounds of the day on a competition map count; every started
    // one uses a slot, so restarting for easier questions gains nothing.
    const today = todayDateString();
    const competition = context.learner === 'preview' ? null : activeCompetitionRow(today);
    const counts = competition && (JSON.parse(competition.viewsJson) as string[]).includes(view.id)
      && countedRoundsToday(context.learner as KaardimangPlayer, competition.id, today) < COUNTED_ROUNDS_PER_DAY;
    const seed = Math.floor(Math.random() * 2 ** 31);
    const state: RoundState = {
      ...buildRound({ view, setId, level }, viewGeometry(view.id), loadStats(context.learner), seededRng(seed)),
      optionSalt: randomBytes(16).toString('hex'),
      // Only a counted round scores (and so pays stars at the end); it alone
      // gets the server's clock. Practice rounds stay as they were.
      ...(counts ? { serverTimed: true } : {})
    };
    const id = `km_${randomUUID()}`;
    db.prepare(`
      INSERT INTO kaardimang_rounds (id, learner, viewId, setId, level, dataVersion, status, stateJson, revision, startActionId, total, startedAt, updatedAt, competitionId, playDate)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(id, context.learner, view.id, setId, level, dataVersionOf(view.id), JSON.stringify(state), input.actionId, state.questions.length, now, now,
      counts ? competition!.id : null, today);
    return toView(loadRow(context, id));
  }).immediate();
}

type StoredStat = { seen: number; learnedAt: string | null; firstTryDays: number; lastFirstTryDay: string | null };

// Updates a place's statistics and tells what the player knew of it before
// this answer, and whether this answer made it learned: right on the first try
// on a second different app day.
function recordTarget(learner: KaardimangLearner, targetKey: string, firstTry: boolean, misses: number, now: string): { before: Mastery; newlyLearned: boolean } {
  const stat = db.prepare('SELECT seen, learnedAt, firstTryDays, lastFirstTryDay FROM kaardimang_target_stats WHERE learner = ? AND targetKey = ?').get(learner, targetKey) as StoredStat | undefined;
  const before = masteryOf(stat);
  const today = todayDateString();
  const newDay = firstTry && stat?.lastFirstTryDay !== today;
  const firstTryDays = (stat?.firstTryDays ?? 0) + (newDay ? 1 : 0);
  const newlyLearned = !stat?.learnedAt && firstTryDays >= 2;
  db.prepare(`
    INSERT INTO kaardimang_target_stats (learner, targetKey, seen, firstTryCorrect, missCount, lastSeenAt, lastMissedAt, firstTryDays, lastFirstTryDay, learnedAt)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(learner, targetKey) DO UPDATE SET
      seen = seen + 1,
      firstTryCorrect = firstTryCorrect + excluded.firstTryCorrect,
      missCount = missCount + excluded.missCount,
      lastSeenAt = excluded.lastSeenAt,
      lastMissedAt = COALESCE(excluded.lastMissedAt, lastMissedAt),
      firstTryDays = excluded.firstTryDays,
      lastFirstTryDay = excluded.lastFirstTryDay,
      learnedAt = COALESCE(learnedAt, excluded.learnedAt)
  `).run(learner, targetKey, firstTry ? 1 : 0, misses, now, misses > 0 ? now : null,
    firstTryDays, newDay ? today : (stat?.lastFirstTryDay ?? null), newlyLearned ? now : null);
  return { before, newlyLearned };
}

// The current question goes on screen: start its speed clock (once) and
// return the round. In a server-timed round this is where the question is
// handed out, so its clock starts before the client can see it; asking early
// only starts it early, and a repeat never restarts it. Any other index
// changes nothing.
export function markShown(context: KaardimangContext, roundId: string, questionIndex: unknown): ShownResponse {
  if (typeof questionIndex !== 'number' || !Number.isInteger(questionIndex)) throw new KaardimangApiError('invalid_request', 'Küsimus puudub.');
  return db.transaction(() => {
    const row = loadRow(context, roundId);
    const state = JSON.parse(row.stateJson) as RoundState;
    if (row.status === 'active' && questionIndex === state.cursor && !state.states[questionIndex].shownAt) {
      const states = [...state.states];
      states[questionIndex] = { ...states[questionIndex], shownAt: nowIso() };
      db.prepare('UPDATE kaardimang_rounds SET stateJson = ? WHERE id = ? AND revision = ?').run(JSON.stringify({ ...state, states }), row.id, row.revision);
    }
    return { ok: true as const, round: toView(loadRow(context, roundId)) };
  }).immediate();
}

export function answer(context: KaardimangContext, roundId: string, input: { actionId: string; revision: number; questionIndex: unknown; answerId: unknown }): AnswerResponse {
  if (typeof input.answerId !== 'string' || !ANSWER_ID_PATTERN.test(input.answerId)) throw new KaardimangApiError('invalid_request', 'Vastus puudub.');
  if (typeof input.questionIndex !== 'number' || !Number.isInteger(input.questionIndex)) throw new KaardimangApiError('invalid_request', 'Küsimus puudub.');
  const sentAnswerId = input.answerId;
  const questionIndex = input.questionIndex;
  return db.transaction(() => {
    const row = loadRow(context, roundId);
    // A retried request: already applied, return what it returned.
    if (row.lastActionId === input.actionId && row.lastResultJson) {
      return { round: toView(row), feedback: JSON.parse(row.lastResultJson) as AnswerResponse['feedback'] };
    }
    if (row.status !== 'active') throw new KaardimangApiError('stale', 'See mänguvoor on juba lõppenud.', toView(row));
    if (row.revision !== input.revision) throw new KaardimangApiError('stale', 'Mäng jätkus teises aknas.', toView(row));
    const state = JSON.parse(row.stateJson) as RoundState;
    if (questionIndex !== state.cursor) throw new KaardimangApiError('not_current_question', 'See küsimus ei ole praegu ekraanil.', toView(row));
    // A server-timed question is answered only after it was handed out.
    if (state.serverTimed && !state.states[state.cursor].shownAt) throw new KaardimangApiError('not_current_question', 'See küsimus ei ole praegu ekraanil.', toView(row));
    const question = state.questions[state.cursor];
    // A button answer arrives as the round's opaque option token.
    const answerId = optionIdForToken(state, question, sentAnswerId);
    if (answerId === undefined) throw new KaardimangApiError('invalid_request', 'See vastus ei sobi selle küsimusega.');
    let result: ReturnType<typeof gradeAnswer>;
    try {
      result = gradeAnswer(question, state.states[state.cursor], answerId);
    } catch {
      throw new KaardimangApiError('invalid_request', 'See vastus ei sobi selle küsimusega.');
    }
    const now = nowIso();
    const states = [...state.states];
    states[state.cursor] = result.state.resolved ? { ...result.state, resolvedAt: now } : result.state;
    let { correct, firstTryCorrect } = row;
    let cursor = state.cursor;
    if (result.state.resolved) {
      if (result.state.resolved === 'correct') correct += 1;
      if (result.state.firstTry) firstTryCorrect += 1;
      const { before, newlyLearned } = recordTarget(context.learner, question.targetKey, Boolean(result.state.firstTry), result.state.attempts, now);
      if (row.competitionId !== null && context.learner !== 'preview') {
        // The clock runs from when the server handed the question out. Rounds
        // from before 4.12 (no serverTimed) keep their rule: from when the
        // client said it appeared, else the previous answer or the start.
        const since = state.serverTimed
          ? state.states[state.cursor].shownAt!
          : state.states[state.cursor].shownAt ?? state.states[state.cursor - 1]?.resolvedAt ?? row.startedAt;
        const score = scoreAnswer({ resolved: result.state.resolved, firstTry: Boolean(result.state.firstTry), mastery: before, level: row.level, elapsedMs: Date.parse(now) - Date.parse(since) });
        db.prepare(`
          INSERT OR IGNORE INTO kaardimang_points (roundId, questionIndex, competitionId, player, targetKey, points, speedBonus, newlyLearned, createdAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(row.id, state.cursor, row.competitionId, context.learner, question.targetKey, score.points, score.speedBonus, newlyLearned ? 1 : 0, now);
      }
      cursor += 1;
    }
    const completed = cursor >= state.questions.length;
    const feedback = { questionIndex: state.cursor, outcome: result.outcome, messageEt: result.messageEt };
    const update = db.prepare(`
      UPDATE kaardimang_rounds
      SET stateJson = ?, revision = revision + 1, lastActionId = ?, lastResultJson = ?, correct = ?, firstTryCorrect = ?,
          status = ?, completedAt = ?, updatedAt = ?
      WHERE id = ? AND revision = ?
    `).run(JSON.stringify({ ...state, states, cursor }), input.actionId, JSON.stringify(feedback), correct, firstTryCorrect,
      completed ? 'completed' : 'active', completed ? now : null, now, row.id, row.revision);
    if (update.changes !== 1) throw new KaardimangApiError('stale', 'Mäng jätkus teises aknas.', toView(loadRow(context, roundId)));
    return { round: toView(loadRow(context, roundId)), feedback };
  }).immediate();
}

// Parent preview: forget everything the preview learner did. Only rows whose
// learner is 'preview' are touched.
export function resetPreview(): { deletedRounds: number } {
  return db.transaction(() => {
    const rounds = db.prepare("DELETE FROM kaardimang_rounds WHERE learner = 'preview'").run().changes;
    db.prepare("DELETE FROM kaardimang_target_stats WHERE learner = 'preview'").run();
    return { deletedRounds: rounds };
  }).immediate();
}

// One child's progress for the parent: finished rounds, countries met, and
// the places missed more often than known.
function childProgress(player: KaardimangPlayer, targets: typeof CATALOG.countries): ParentChildProgress {
  const stats = loadStats(player);
  const practiced = targets.filter((country) => (stats.get(`country:${country.id}`)?.seen ?? 0) + (stats.get(`capital:${country.id}`)?.seen ?? 0) > 0);
  const toReview = [...stats.entries()]
    .filter(([key, stat]) => stat.missCount > stat.firstTryCorrect && (key.startsWith('country:') || key.startsWith('capital:')))
    .sort((left, right) => right[1].missCount - left[1].missCount)
    .slice(0, 10)
    .map(([key]) => nameOf(key.split(':')[1]));
  const rounds = (db.prepare("SELECT COUNT(*) AS count FROM kaardimang_rounds WHERE learner = ? AND status = 'completed'").get(player) as { count: number }).count;
  return { player, name: PLAYER_NAMES[player], rounds, practiced: practiced.length, practicedOf: targets.length, toReview: [...new Set(toReview)] };
}

// The parent's read-only summary: data coverage and both children's progress.
export function parentOverview(): ParentKaardimangResponse {
  const targets = CATALOG.countries.filter((country) => country.target);
  return {
    dataVersion: DATA_VERSION,
    ekiAsOf: CATALOG.ekiAsOf,
    countries: targets.length,
    exploreOnly: CATALOG.countries.filter((country) => !country.target).map((country) => country.nameEt),
    noCapitalQuestion: targets.filter((country) => !quizCapital(country)).map((country) => ({
      nameEt: country.nameEt,
      reasonEt: country.capitals.length === 0 ? (country.noteEt ?? 'Pealinna ei ole.') : country.capitals.length > 1
        ? `Mitu pealinna: ${country.capitals.map((capital) => `${capital.nameEt} (${capital.roleLabelEt})`).join(', ')}.`
        : (country.capitals[0].noteEt ?? 'Pealinna staatus vajab selgitust.')
    })),
    children: CHILD_PLAYERS.map((player) => childProgress(player, targets))
  };
}
