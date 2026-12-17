import db from '@/lib/db';
import { ENGLISH_VOCABULARY } from '@/lib/englishVocabulary';
import { isFairFirstSoundDistractor, KIRSI_FIRST_SOUND_TASKS } from '@/lib/kirsiFirstSoundTasks';
import { generateSiblingQuestion, hasSiblingGenerator, questionContentKey } from '@/lib/exercises/siblingQuestion';
import { KIRSI_READING_PAIRS } from '@/lib/kirsiReadingPairs';
import { kiurTextProblemPoolV5 } from '@/lib/kiurTextProblems';
import { addAppDays, isoToAppDate } from '@/lib/appDate';
import { exerciseKeyForAttempt, getStudyReward } from '@/lib/learningPoints';
import { insertServerAttempt, settleServerAttempt } from '@/lib/server/attempts/attemptRow';
import { foldedMistakeKey, plainTextKey } from '@/lib/shared/answerNormalize';
import { cleanScienceAnswer, getScienceTaskById } from '@/lib/loodusopetus/tasks';
import { isChoiceTask, type ChoiceScienceTask } from '@/lib/loodusopetus/types';
import {
  hasChoiceList,
  isRemediationAnswerCorrect,
  isRemediationRendererType,
  ORDERING_SEPARATOR,
  type RemediationQuestion,
  type RemediationRendererType
} from '@/lib/shared/remediationQuestion';
import { rewardPolicyByVersion, studyValueFactor } from '@/lib/server/rewards/policy';
import { getCanonicalRewardSummary } from '@/lib/server/rewards/projection';
import { getBalance, Learner, nowIso } from '@/lib/tasks';
import { isQuestionVisual } from '@/lib/types';
import { isFigureLabelling } from '@/lib/visualLabels';
import { lcgRng, shuffleWithRng } from '@/lib/random';

export { REMEDIATION_RENDERER_TYPES } from '@/lib/shared/remediationQuestion';
export type { RemediationQuestion, RemediationRendererType } from '@/lib/shared/remediationQuestion';

// At most this many questions a round; fewer when the open mistakes cannot
// fill it without asking the same question twice.
export const REMEDIATION_QUESTION_COUNT = 15;
export const REMEDIATION_MIN_OPEN_MISTAKES = 5;
// Smart review (spaced repetition, as in Anki or a Leitner box): once a
// mistake is answered right in Kordamine it comes back after 1, 3, 7 and 21
// days. Right on the 21-day review as well, it counts as learned and leaves the
// pool. A wrong answer at any step starts the schedule again from the top.
// A right answer counts once per app day, so one lucky afternoon cannot rush it.
export const REMEDIATION_REVIEW_INTERVAL_DAYS = [1, 3, 7, 21] as const;
export const REMEDIATION_CORRECT_DAYS_TO_CLEAR = REMEDIATION_REVIEW_INTERVAL_DAYS.length + 1;

type SavedQuestion = {
  id?: string;
  question?: string;
  userAnswer?: string;
  correctAnswer?: number;
  correctAnswers?: number[];
  isCorrect?: boolean;
  kind?: 'numeric' | 'ordering' | 'choice' | 'text';
  choiceOptions?: string[];
  expectedUnit?: string;
  image?: string;
  word?: string;
  correctLetter?: string;
  selectedLetter?: string;
  correctWord?: string;
  selectedWord?: string;
  correctAnswerText?: string;
  acceptedAnswers?: string[];
  selectedAnswer?: string;
  estonian?: string;
  explanation?: string;
  text?: string;
  type?: string;
  emoji?: string;
  objectLabel?: string;
  count?: number;
  choices?: number[];
  orderingCards?: Array<{ id: string; label: string; valueMm: number }>;
  orderingDirection?: 'asc' | 'desc';
  clockHour?: number;
  clockMinutes?: 0 | 15 | 30 | 45;
  visual?: string;
  visualKnownDegrees?: number;
  visualLabels?: string;
};

type PromptSnapshot = RemediationQuestion & {
  exerciseKey: string;
  wrongAnswerLabel: string;
  originalQuestionData: SavedQuestion;
  // Where the question came from, so Kordamine can ask a sibling with new
  // numbers from the same generator. Absent in mistakes captured before.
  source?: { learner: Learner; subject: string; topic: string; category: string };
};

type MistakeRow = {
  id: number;
  learner: Learner;
  mistakeKey: string;
  exerciseKey: string;
  rendererType: RemediationRendererType;
  status: 'open' | 'resolved';
  promptSnapshotJson: string;
  correctAnswerSnapshot: string;
  lastWrongAnswerSnapshot: string | null;
  wrongCount: number;
  reviewWrongCount: number;
  reviewCorrectCount: number;
  lastCorrectReviewDate: string | null;
  firstWrongAt: string;
  lastWrongAt: string;
  lastReviewedAt: string | null;
  resolvedAt: string | null;
  resolvedByAttemptId: number | null;
  sourceAttemptId: number | null;
  sourceQuestionIndex: number | null;
  createdAt: string;
  updatedAt: string;
};

type SessionRow = {
  id: number;
  learner: Learner;
  completedAt: string | null;
  historyAttemptId: number | null;
  score: number | null;
};

type SessionItemRow = {
  id: number;
  sessionId: number;
  mistakeId: number;
  position: number;
  renderedQuestionJson: string;
  childAnswer: string | null;
  isCorrect: number | null;
};

// Mistake-key normalization (no decimal-comma folding, so "1,5" and "1.5" stay
// distinct prompts). It folds diacritics and must stay exactly as it is: keys
// of mistakes already in the pool were built with it, and a changed key would
// fork them instead of deduplicating. Answer comparison lives in the shared
// module so the browser and the server agree; see remediationAnswerMatches.
const normalize = foldedMistakeKey;

// Option identity for building a choice list: case and spacing only. "\u00c4" and
// "A" are different options, so a first-sound task keeps both on screen.
function optionKey(value: unknown) {
  return plainTextKey(value, 'NFC', 'et');
}

function unique(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = optionKey(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function shuffle<T>(values: T[], seed: number) {
  return shuffleWithRng(lcgRng(seed), values);
}

function distractorsFor(type: RemediationRendererType) {
  if (type === 'initial_sound') {
    return unique(KIRSI_FIRST_SOUND_TASKS.flatMap((task) => task.options));
  }
  if (type === 'word_picture_choice') {
    return unique(KIRSI_READING_PAIRS.map((pair) => pair.word));
  }
  if (type === 'sprint_word_choice') {
    return unique(ENGLISH_VOCABULARY.map((word) => word.estonian));
  }
  return [];
}

// Every answer that counts as right, plus what the child actually picked, must
// survive the cap — otherwise a question with more options than `total` renders
// without a right answer and cannot be answered at all.
function choicesWithDistractors(snapshot: PromptSnapshot, seed: number, total = 5) {
  // «Esimene häälik» never offers a letter that sounds the same (B for P) or
  // starts another name for the picture, not even the one picked last time.
  const firstSoundTask = snapshot.rendererType === 'initial_sound'
    ? KIRSI_FIRST_SOUND_TASKS.find((task) => task.word === snapshot.targetWord && task.correctLetter === snapshot.correctAnswerLabel)
    : undefined;
  const fair = (choice: string) => !firstSoundTask || choice === firstSoundTask.correctLetter || isFairFirstSoundDistractor(firstSoundTask, choice);
  const required = unique([
    ...(snapshot.acceptedAnswerLabels?.length ? snapshot.acceptedAnswerLabels : [snapshot.correctAnswerLabel]),
    snapshot.wrongAnswerLabel
  ].filter(fair));
  const base = unique([...required, ...(snapshot.choices ?? []).filter(fair)]);
  const fillers = distractorsFor(snapshot.rendererType).filter((choice) => fair(choice) && !base.some((existing) => optionKey(existing) === optionKey(choice)));
  return shuffle(unique([...base, ...fillers]).slice(0, Math.max(total, required.length)), seed);
}

// Comparison questions (e.g. "83 ___ 78") carry no choiceOptions; their
// correctAnswer is encoded as -1/0/1 meaning </=/>. Everywhere else in the app
// these render as the three sign buttons, so we map them the same way here.
function comparisonSign(code: number): string {
  return code === -1 ? '<' : code === 0 ? '=' : code === 1 ? '>' : '';
}

function isComparisonQuestion(question: { kind?: string; choiceOptions?: string[] }) {
  return question.kind === 'choice' && !question.choiceOptions?.length;
}

// Every answer that counts as right. Most questions have exactly one; a few
// choice questions list several indexes in correctAnswers ("Vali sobiv ühik"
// accepts mm, cm and dm) and text problems carry spelled-out alternatives in
// acceptedAnswers ("15.05" for "kell 15.05"). Both used to be dropped.
function acceptedLabels(question: SavedQuestion): string[] {
  const options = question.choiceOptions;
  if (options?.length && question.correctAnswers?.length) {
    return unique(question.correctAnswers.map((index) => options[index]).filter((label): label is string => Boolean(label)));
  }
  if (question.acceptedAnswers?.length && typeof question.correctAnswerText === 'string') {
    return unique([question.correctAnswerText, ...question.acceptedAnswers]);
  }
  return [];
}

function correctLabel(question: SavedQuestion) {
  if (typeof question.correctAnswerText === 'string') return question.correctAnswerText;
  if (typeof question.correctWord === 'string') return question.correctWord;
  if (typeof question.correctLetter === 'string') return question.correctLetter;
  if (question.choiceOptions?.length && typeof question.correctAnswer === 'number') return question.choiceOptions[question.correctAnswer] ?? '';
  if (isComparisonQuestion(question) && typeof question.correctAnswer === 'number') {
    const sign = comparisonSign(question.correctAnswer);
    if (sign) return sign;
  }
  if (typeof question.correctAnswer === 'number') return String(question.correctAnswer);
  return '';
}

function rendererFor(learner: Learner, subject: string, topic: string, question: SavedQuestion): RemediationRendererType | null {
  if (subject === 'matemaatika') {
    if (question.kind === 'text' || question.type === 'text-problem') return 'math_text_answer';
    if (learner === 'kirsi' && topic === 'loendamine' && question.type === 'counting') return 'counting_choice';
    if (question.kind === 'ordering') return 'ordering_sequence';
    return question.kind === 'choice' ? 'math_multiple_choice' : 'math_numeric';
  }
  if (learner === 'kirsi' && subject === 'lugemine' && topic === 'esimene-haalik') return 'initial_sound';
  if (learner === 'kirsi' && subject === 'lugemine' && topic === 'pilt-ja-sona') return 'word_picture_choice';
  if (learner === 'kiur' && subject === 'lugemine') return 'word_choice';
  if (learner === 'kiur' && subject === 'inglise-keel' && topic === 'sprint') return 'sprint_word_choice';
  // Only the single-choice science task types. 'sort' and 'match' are answered
  // by grouping items and pairing terms, which Kordamine has no control for, so
  // they stay out of the pool rather than being flattened into a guess.
  if (subject === 'loodusopetus') return scienceChoiceTask(question) ? 'science_choice' : null;
  return null;
}

// The saved science question carries the dataset task id, so the task itself is
// the source of truth for the prompt, the choices and the right answer.
function scienceChoiceTask(question: SavedQuestion): ChoiceScienceTask | null {
  const task = question.id ? getScienceTaskById(question.id) : undefined;
  if (!task || task.type !== question.type || !isChoiceTask(task)) return null;
  return task;
}

type SnapshotInput = {
  learner: Learner;
  subject: string;
  topic: string;
  category: string;
  question: SavedQuestion;
  questionIndex: number;
};

// The dataset id is the only field the replay trusts: the prompt, the diagram,
// the options and the right answer are all read back from the dataset when the
// session is built, so a snapshot can never disagree with the task it refers
// to. The raw saved question is kept alongside for debugging, as elsewhere.
function buildScienceSnapshot(input: SnapshotInput): PromptSnapshot | null {
  const task = scienceChoiceTask(input.question);
  const wrongAnswerLabel = input.question.userAnswer || input.question.selectedAnswer || '';
  if (!task || !wrongAnswerLabel) return null;

  return {
    sessionItemId: 0,
    mistakeId: 0,
    rendererType: 'science_choice',
    exerciseKey: exerciseKeyForAttempt(input.learner, input.category, input.topic),
    promptText: `${task.title}: ${task.prompt}`,
    correctAnswerLabel: cleanScienceAnswer(task.correctAnswerText),
    wrongAnswerLabel,
    scienceTaskId: task.id,
    originalQuestionData: input.question
  };
}

// Ordering is answered by arranging the cards, so the right answer is a
// sequence, not a label. The cards carry the measurement that defines the
// order, so it is derived here once and stored as the sequence the child has to
// reproduce; the cards themselves are kept in the order they were presented in.
function buildOrderingSnapshot(input: SnapshotInput): PromptSnapshot | null {
  const cards = input.question.orderingCards ?? [];
  const wrongAnswerLabel = input.question.userAnswer || '';
  if (cards.length < 2 || !input.question.question || !wrongAnswerLabel) return null;
  if (cards.some((card) => !card.id || !card.label || typeof card.valueMm !== 'number')) return null;

  const correctOrder = [...cards]
    .sort((a, b) => input.question.orderingDirection === 'desc' ? b.valueMm - a.valueMm : a.valueMm - b.valueMm)
    .map((card) => card.label);

  return {
    sessionItemId: 0,
    mistakeId: 0,
    rendererType: 'ordering_sequence',
    exerciseKey: exerciseKeyForAttempt(input.learner, input.category, input.topic),
    promptText: input.question.question,
    correctAnswerLabel: correctOrder.join(ORDERING_SEPARATOR),
    wrongAnswerLabel,
    orderingCards: cards.map((card) => ({ id: card.id, label: card.label })),
    originalQuestionData: input.question
  };
}

function buildSnapshot(input: SnapshotInput): PromptSnapshot | null {
  if (input.question.isCorrect !== false) return null;
  const rendererType = rendererFor(input.learner, input.subject, input.topic, input.question);
  if (!rendererType) return null;
  if (rendererType === 'science_choice') return buildScienceSnapshot(input);
  if (rendererType === 'ordering_sequence') return buildOrderingSnapshot(input);

  const rawPromptText = input.question.question || '';
  const correctAnswerLabel = correctLabel(input.question);
  const wrongAnswerLabel = input.question.userAnswer || input.question.selectedAnswer || input.question.selectedLetter || input.question.selectedWord || '';
  if (!rawPromptText || !correctAnswerLabel || !wrongAnswerLabel) return null;

  const exerciseKey = exerciseKeyForAttempt(input.learner, input.category, input.topic);
  const choices = !hasChoiceList(rendererType)
    ? undefined
    : isComparisonQuestion(input.question)
    ? ['<', '=', '>']
    : unique([...(input.question.choiceOptions ?? []), correctAnswerLabel, wrongAnswerLabel]);
  const accepted = acceptedLabels(input.question);
  const isKirsiMath = input.learner === 'kirsi' && input.subject === 'matemaatika';
  const promptText = rendererType === 'initial_sound'
    ? ''
    : rendererType === 'word_picture_choice'
    ? 'Vali õige sõna.'
    : input.question.question || '';
  const promptImage = rendererType === 'word_picture_choice' || rendererType === 'initial_sound'
    ? input.question.image
    : undefined;

  return {
    sessionItemId: 0,
    mistakeId: 0,
    rendererType,
    exerciseKey,
    promptText,
    promptImage,
    promptEmoji: rendererType === 'counting_choice' ? input.question.emoji : undefined,
    objectLabel: rendererType === 'counting_choice' ? input.question.objectLabel : undefined,
    count: rendererType === 'counting_choice' ? input.question.count : undefined,
    targetWord: input.question.word,
    readingText: input.question.text,
    correctAnswerLabel,
    acceptedAnswerLabels: accepted.length > 1 ? accepted : undefined,
    wrongAnswerLabel,
    expectedUnit: isKirsiMath ? undefined : input.question.expectedUnit,
    clockHour: input.question.type === 'clock' ? input.question.clockHour : undefined,
    clockMinutes: input.question.type === 'clock' ? input.question.clockMinutes : undefined,
    promptVisual: isQuestionVisual(input.question.visual) ? input.question.visual : undefined,
    promptVisualKnownDegrees: input.question.visualKnownDegrees,
    promptVisualLabels: isFigureLabelling(input.question.visualLabels) ? input.question.visualLabels : undefined,
    choices,
    originalQuestionData: input.question,
    source: { learner: input.learner, subject: input.subject, topic: input.topic, category: input.category }
  };
}

function mistakeKeyFor(snapshot: PromptSnapshot) {
  const parts = [snapshot.exerciseKey, snapshot.rendererType, normalize(snapshot.promptText), normalize(snapshot.promptImage), normalize(snapshot.targetWord), normalize(snapshot.correctAnswerLabel)];
  // Appended, never inserted: an extra trailing segment leaves the key of every
  // renderer that does not use it byte-identical, so mistakes already open in
  // the pool keep deduplicating against new captures instead of forking.
  if (snapshot.scienceTaskId) parts.push(snapshot.scienceTaskId);
  return parts.join('|');
}

export function captureMistakesForAttempt(input: {
  attemptId: number;
  learner: Learner | null;
  subject: string | null;
  topic: string;
  category: string;
  questions: unknown;
}) {
  if (!input.learner || !input.subject || input.subject === 'kordamine' || !Array.isArray(input.questions)) return;
  const wrongAt = nowIso();

  for (let index = 0; index < input.questions.length; index += 1) {
    try {
      const question = input.questions[index] as SavedQuestion;
      const snapshot = buildSnapshot({ learner: input.learner, subject: input.subject, topic: input.topic, category: input.category, question, questionIndex: index });
      if (!snapshot) continue;
      const mistakeKey = mistakeKeyFor(snapshot);
      const promptSnapshotJson = JSON.stringify(snapshot);

      db.prepare(`
        INSERT INTO mistake_pool (
          learner, mistakeKey, exerciseKey, rendererType, status, promptSnapshotJson, correctAnswerSnapshot,
          lastWrongAnswerSnapshot, wrongCount, reviewWrongCount, firstWrongAt, lastWrongAt,
          sourceAttemptId, sourceQuestionIndex, createdAt, updatedAt
        )
        VALUES (?, ?, ?, ?, 'open', ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(learner, mistakeKey) DO UPDATE SET
          status = 'open',
          promptSnapshotJson = excluded.promptSnapshotJson,
          lastWrongAnswerSnapshot = excluded.lastWrongAnswerSnapshot,
          wrongCount = wrongCount + 1,
          reviewCorrectCount = 0,
          lastCorrectReviewDate = NULL,
          lastWrongAt = excluded.lastWrongAt,
          resolvedAt = NULL,
          resolvedByAttemptId = NULL,
          sourceAttemptId = excluded.sourceAttemptId,
          sourceQuestionIndex = excluded.sourceQuestionIndex,
          updatedAt = excluded.updatedAt
      `).run(input.learner, mistakeKey, snapshot.exerciseKey, snapshot.rendererType, promptSnapshotJson, snapshot.correctAnswerLabel, snapshot.wrongAnswerLabel, wrongAt, wrongAt, input.attemptId, index, wrongAt, wrongAt);
    } catch (error) {
      console.warn('Mistake capture skipped', error);
    }
  }
}

// The app day a mistake is next due, or null when it is due now: never yet
// answered right in Kordamine, or wrong again since. Derived from the two
// columns the day count already keeps, so mistakes saved before smart review
// fall into the schedule as they are, with no migration.
export function remediationNextReviewDate(reviewCorrectCount: number, lastCorrectReviewDate: string | null): string | null {
  if (reviewCorrectCount <= 0 || !lastCorrectReviewDate) return null;
  const step = Math.min(reviewCorrectCount, REMEDIATION_REVIEW_INTERVAL_DAYS.length) - 1;
  return addAppDays(lastCorrectReviewDate, REMEDIATION_REVIEW_INTERVAL_DAYS[step]);
}

function remediationToday() {
  return isoToAppDate(nowIso()) ?? nowIso().slice(0, 10);
}

function isDue(row: Pick<MistakeRow, 'reviewCorrectCount' | 'lastCorrectReviewDate'>, today: string) {
  const next = remediationNextReviewDate(row.reviewCorrectCount, row.lastCorrectReviewDate);
  return next === null || next <= today;
}

// A mistake is only usable when this build knows its renderer type AND can
// rebuild a complete question from the stored snapshot. Both the badge and the
// session are built from this one list, so the count a child sees can never
// promise more than the session can actually deliver. Only what is due today
// is listed: a mistake answered right waits for its next review day.
function dueRenderableMistakes(learner: Learner) {
  const rows = db.prepare(`
    SELECT *
    FROM mistake_pool
    WHERE learner = ? AND status = 'open'
    ORDER BY wrongCount DESC, lastWrongAt DESC, id ASC
  `).all(learner) as MistakeRow[];
  const today = remediationToday();
  const due = rows.filter((row) => isDue(row, today) && isRemediationRendererType(row.rendererType) && questionForMistake(row, 0) !== null);
  // Scheduled reviews first: they are the ones a missed day would push back.
  return [...due.filter((row) => row.reviewCorrectCount > 0), ...due.filter((row) => row.reviewCorrectCount <= 0)];
}

// Kordamine opens once five fresh mistakes have gathered, as before, and also
// on any day a scheduled review falls due, so a review is never left waiting
// for unrelated mistakes to pile up.
function remediationOpens(rows: MistakeRow[]) {
  return rows.length >= REMEDIATION_MIN_OPEN_MISTAKES || rows.some((row) => row.reviewCorrectCount > 0);
}

export function getRemediationStatus(learner: Learner) {
  const rows = dueRenderableMistakes(learner);
  return { dueCount: rows.length, reviewCount: rows.filter((row) => row.reviewCorrectCount > 0).length, opens: remediationOpens(rows) };
}

export function getOpenRenderableMistakeCount(learner: Learner) {
  return dueRenderableMistakes(learner).length;
}

function parseSnapshot(raw: string): PromptSnapshot | null {
  try {
    const parsed = JSON.parse(raw) as PromptSnapshot;
    return parsed && typeof parsed.promptText === 'string' && typeof parsed.correctAnswerLabel === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

// Repairs comparison snapshots captured before the </=/> mapping fix, where the
// correct answer was stored as the raw code "-1"/"0"/"1" and the choices ended
// up as e.g. ["1", "<"] — making the question impossible. Mutates in place.
function repairLegacyComparison(snapshot: PromptSnapshot) {
  if (snapshot.rendererType !== 'math_multiple_choice') return;
  const original = snapshot.originalQuestionData;
  if (original?.choiceOptions?.length) return; // real multiple-choice, not a comparison
  if (!/^-?[01]$/.test(String(snapshot.correctAnswerLabel))) return;
  const sign = comparisonSign(Number(snapshot.correctAnswerLabel));
  if (!sign) return;
  snapshot.correctAnswerLabel = sign;
  snapshot.choices = ['<', '=', '>'];
}

// Rebuilt entirely from the dataset. If the task is gone, has stopped being a
// choice task, or has two options that read the same (so a text answer could
// not say which was picked), the mistake is skipped rather than guessed at.
function scienceQuestionForSnapshot(snapshot: PromptSnapshot, mistakeId: number, sessionItemId: number, seed: number): RemediationQuestion | null {
  const task = snapshot.scienceTaskId ? getScienceTaskById(snapshot.scienceTaskId) : undefined;
  if (!task || !isChoiceTask(task)) return null;

  const choices = task.choices.map((choice) => cleanScienceAnswer(choice.text));
  const correctAnswerLabel = cleanScienceAnswer(task.correctAnswerText);
  if (unique(choices).length !== choices.length) return null;
  if (!choices.some((choice) => optionKey(choice) === optionKey(correctAnswerLabel))) return null;

  return {
    sessionItemId,
    mistakeId,
    rendererType: 'science_choice',
    promptText: task.prompt,
    scienceTitle: task.title,
    scienceTaskId: task.id,
    scienceTaskType: task.type,
    scienceDiagram: task.type === 'visual_choice' ? task.diagram : task.type === 'data_evidence' ? task.diagram : undefined,
    scienceData: task.type === 'data_evidence' ? task.data : undefined,
    readingText: task.type === 'reading_choice' ? task.text : undefined,
    correctAnswerLabel,
    choices: shuffle(choices, seed)
  };
}

const TEXT_PROBLEMS_BY_ID = new Map(kiurTextProblemPoolV5.map((task) => [task.id, task]));

function questionForMistake(row: MistakeRow, position: number, sessionItemId = 0): RemediationQuestion | null {
  const snapshot = parseSnapshot(row.promptSnapshotJson);
  if (!snapshot) return null;
  repairLegacyComparison(snapshot);
  return questionForSnapshot(snapshot, row.id, position, sessionItemId);
}

function questionForSnapshot(snapshot: PromptSnapshot, mistakeId: number, position: number, sessionItemId = 0): RemediationQuestion | null {
  const seed = mistakeId * 997 + position * 37;
  if (snapshot.rendererType === 'science_choice') return scienceQuestionForSnapshot(snapshot, mistakeId, sessionItemId, seed);
  const choices = !hasChoiceList(snapshot.rendererType) ? undefined : choicesWithDistractors(snapshot, seed, snapshot.rendererType === 'initial_sound' ? 3 : 5);
  const original = snapshot.originalQuestionData ?? {};
  const promptText = snapshot.rendererType === 'initial_sound'
    ? ''
    : snapshot.rendererType === 'word_picture_choice'
    ? 'Vali õige sõna.'
    : snapshot.promptText;
  const promptImage = snapshot.rendererType === 'initial_sound' || snapshot.rendererType === 'word_picture_choice'
    ? original.image ?? snapshot.promptImage
    : snapshot.promptImage;
  const expectedUnit = snapshot.exerciseKey.startsWith('kirsi.math.') ? undefined : snapshot.expectedUnit;
  // The raw saved question has been stored in full since the first version of
  // this module, so visuals recorded before promptVisual existed are recovered
  // from there. A visual this build cannot draw makes the whole question
  // unusable rather than a silently pictureless one — never guess.
  const rawVisual = original.visual ?? snapshot.promptVisual;
  if (rawVisual !== undefined && !isQuestionVisual(rawVisual)) return null;
  return {
    sessionItemId,
    mistakeId,
    rendererType: snapshot.rendererType,
    promptText,
    promptImage,
    promptEmoji: original.emoji ?? snapshot.promptEmoji,
    objectLabel: original.objectLabel ?? snapshot.objectLabel,
    count: original.count ?? snapshot.count,
    targetWord: original.word ?? snapshot.targetWord,
    readingText: original.text ?? snapshot.readingText,
    correctAnswerLabel: snapshot.correctAnswerLabel,
    acceptedAnswerLabels: snapshot.acceptedAnswerLabels,
    orderingCards: snapshot.orderingCards,
    expectedUnit,
    clockHour: original.type === 'clock' ? original.clockHour ?? snapshot.clockHour : snapshot.clockHour,
    clockMinutes: original.type === 'clock' ? original.clockMinutes ?? snapshot.clockMinutes : snapshot.clockMinutes,
    promptVisual: rawVisual,
    promptVisualKnownDegrees: original.visualKnownDegrees ?? snapshot.promptVisualKnownDegrees,
    // The figure's lettering decides which letter is right, so it travels with
    // the drawing; absent (v1/v2 questions) means the original lettering.
    promptVisualLabels: isFigureLabelling(original.visualLabels) ? original.visualLabels : isFigureLabelling(snapshot.promptVisualLabels) ? snapshot.promptVisualLabels : undefined,
    ...textProblemRulesFor(snapshot),
    choices
  };
}

// A text problem is revised with today's reading of its answer: the current
// bank's accepted forms and answer rules (generator v5), whichever version the
// mistake was made with. Revision is a new session, so being as forgiving as
// the runner is now never re-scores an old attempt.
function textProblemRulesFor(snapshot: PromptSnapshot): Pick<RemediationQuestion, 'textAnswerRules' | 'acceptedAnswerLabels'> {
  if (snapshot.rendererType !== 'math_text_answer') return {};
  const taskId = String(snapshot.originalQuestionData?.id ?? '').replace(/-\d+$/, '');
  const task = TEXT_PROBLEMS_BY_ID.get(taskId);
  if (!task) return {};
  const accepted = [...new Set([snapshot.correctAnswerLabel, ...(snapshot.acceptedAnswerLabels ?? []), task.answer, ...(task.acceptedAnswers ?? [])])];
  return { textAnswerRules: task.textAnswerRules, acceptedAnswerLabels: accepted.length > 1 ? accepted : undefined };
}

// Explicit return type: `db` is untyped (better-sqlite3 ships no types here),
// so db.transaction() would otherwise widen the whole session to `any` at every
// call site, including the API route.
// A sibling of a generated question: same template, new numbers (see
// siblingQuestion.ts), rendered like a freshly captured mistake. Null when the
// mistake has no generator, predates stored sources, or no new question comes.
function siblingQuestionFor(row: MistakeRow, position: number, avoid: ReadonlySet<string>): { question: RemediationQuestion; key: string } | null {
  const snapshot = parseSnapshot(row.promptSnapshotJson);
  const source = snapshot?.source;
  if (!snapshot || !source || source.subject !== 'matemaatika' || snapshot.rendererType === 'math_text_answer') return null;
  if (!hasSiblingGenerator(source)) return null;
  const original = snapshot.originalQuestionData;
  if (!original?.question) return null;
  const generated = generateSiblingQuestion({
    learner: source.learner, topic: source.topic, category: source.category,
    question: original as Parameters<typeof generateSiblingQuestion>[0]['question']
  }, row.id * 131 + position * 17 + Date.parse(nowIso()) % 100_000, avoid);
  if (!generated) return null;
  const correct = correctLabel(generated as SavedQuestion);
  const siblingSnapshot = buildSnapshot({
    learner: source.learner, subject: source.subject, topic: source.topic, category: source.category,
    // Captured as if answered wrong with the right answer, so no stale wrong
    // option of the original is carried into the new question.
    question: { ...(generated as SavedQuestion), isCorrect: false, userAnswer: correct },
    questionIndex: 0
  });
  if (!siblingSnapshot || siblingSnapshot.rendererType !== snapshot.rendererType) return null;
  const question = questionForSnapshot(siblingSnapshot, row.id, position);
  return question ? { question, key: questionContentKey(generated) } : null;
}

// Each open mistake once: a generated one as a sibling with new numbers, a
// fixed one as it was. Rounds are topped up to REMEDIATION_QUESTION_COUNT with
// further siblings, never with a question already in the round.
function planRemediationRound(openRows: MistakeRow[]) {
  const planned: Array<{ row: MistakeRow; question: RemediationQuestion }> = [];
  const used = new Set<string>();
  const usedReplay = new Set<number>();
  for (const row of openRows) {
    if (planned.length >= REMEDIATION_QUESTION_COUNT) break;
    const sibling = siblingQuestionFor(row, planned.length, used);
    if (sibling) {
      used.add(sibling.key);
      planned.push({ row, question: sibling.question });
      continue;
    }
    const replay = questionForMistake(row, planned.length);
    if (!replay) continue;
    usedReplay.add(row.id);
    planned.push({ row, question: replay });
  }
  for (let pass = 0; pass < 3 && planned.length < REMEDIATION_QUESTION_COUNT; pass += 1) {
    for (const row of openRows) {
      if (planned.length >= REMEDIATION_QUESTION_COUNT) break;
      if (usedReplay.has(row.id)) continue;
      const sibling = siblingQuestionFor(row, planned.length, used);
      if (!sibling) continue;
      used.add(sibling.key);
      planned.push({ row, question: sibling.question });
    }
  }
  return planned;
}

// Not an error on the page: Kordamine simply has too little to review yet.
export class RemediationClosedError extends Error {}

export function startRemediationSession(learner: Learner): { sessionId: number; questions: RemediationQuestion[] } {
  const openRows = dueRenderableMistakes(learner);
  if (!remediationOpens(openRows)) {
    throw new RemediationClosedError(`Kordamine avaneb siis, kui kogunenud on ${REMEDIATION_MIN_OPEN_MISTAKES} asja.`);
  }

  const planned = planRemediationRound(openRows);
  if (!planned.length) throw new Error('Harjutust ei saanud alustada.');

  const createdAt = nowIso();
  const tx = db.transaction(() => {
    const session = db.prepare(`
      INSERT INTO remediation_sessions (learner, startedAt, questionCount, metadataJson)
      VALUES (?, ?, ?, ?)
    `).run(learner, createdAt, planned.length, JSON.stringify({ openMistakeCount: openRows.length }));
    const sessionId = Number(session.lastInsertRowid);
    const questions: RemediationQuestion[] = [];

    planned.forEach(({ row, question }, index) => {
      const item = db.prepare(`
        INSERT INTO remediation_session_items (sessionId, mistakeId, position, renderedQuestionJson)
        VALUES (?, ?, ?, ?)
      `).run(sessionId, row.id, index, JSON.stringify(question));
      const sessionItemId = Number(item.lastInsertRowid);
      const questionWithId = { ...question, sessionItemId };
      db.prepare('UPDATE remediation_session_items SET renderedQuestionJson = ? WHERE id = ?').run(JSON.stringify(questionWithId), sessionItemId);
      questions.push(questionWithId);
    });

    return { sessionId, questions };
  });

  return tx();
}

export function getRemediationSession(sessionId: number, learner: Learner) {
  const session = db.prepare('SELECT * FROM remediation_sessions WHERE id = ? AND learner = ?').get(sessionId, learner) as SessionRow | undefined;
  if (!session) return null;
  const items = db.prepare('SELECT * FROM remediation_session_items WHERE sessionId = ? ORDER BY position ASC').all(sessionId) as SessionItemRow[];
  const questions = items.map((item) => parseSnapshotSafeQuestion(item.renderedQuestionJson)).filter((item): item is RemediationQuestion => Boolean(item));
  return { session, questions };
}

function parseSnapshotSafeQuestion(raw: string): RemediationQuestion | null {
  try {
    const parsed = JSON.parse(raw) as RemediationQuestion;
    return parsed && typeof parsed.sessionItemId === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

export function submitRemediationSession(input: {
  learner: Learner;
  sessionId: number;
  answers: Array<{ sessionItemId: number; answer: string }>;
  elapsedSeconds: number;
}) {
  const tx = db.transaction(() => {
    const session = db.prepare('SELECT * FROM remediation_sessions WHERE id = ? AND learner = ?').get(input.sessionId, input.learner) as SessionRow | undefined;
    if (!session) throw new Error('Kordamist ei leitud.');
    if (session.completedAt && session.historyAttemptId) {
      // A retry never settles anything again: it reports the reward the first
      // submission recorded, from whichever engine settled it.
      const stored = db.prepare('SELECT questionCount FROM attempts WHERE id = ?').get(session.historyAttemptId) as { questionCount: number } | undefined;
      return { historyAttemptId: session.historyAttemptId, score: session.score ?? 0, questionCount: stored?.questionCount ?? REMEDIATION_QUESTION_COUNT, reward: savedRemediationReward(session.historyAttemptId), resolvedCount: 0, comebackCount: 0 };
    }

    const items = db.prepare('SELECT * FROM remediation_session_items WHERE sessionId = ? ORDER BY position ASC').all(input.sessionId) as SessionItemRow[];
    // Rounds made before variable length always had REMEDIATION_QUESTION_COUNT.
    const roundLength = (db.prepare('SELECT questionCount FROM remediation_sessions WHERE id = ?').get(input.sessionId) as { questionCount: number | null } | undefined)?.questionCount ?? REMEDIATION_QUESTION_COUNT;
    if (!items.length || items.length !== roundLength) throw new Error('Kordamine ei ole valmis.');
    const answerMap = new Map(input.answers.map((answer) => [answer.sessionItemId, String(answer.answer ?? '')]));
    const answeredAt = nowIso();
    const latestByMistake = new Map<number, { allCorrect: boolean; anyWrong: boolean }>();
    const historyQuestions = items.map((item) => {
      const question = parseSnapshotSafeQuestion(item.renderedQuestionJson);
      if (!question) throw new Error('Küsimust ei saanud lugeda.');
      const childAnswer = answerMap.get(item.id) ?? '';
      const isCorrect = isRemediationAnswerCorrect(question, childAnswer);
      const current = latestByMistake.get(item.mistakeId) ?? { allCorrect: true, anyWrong: false };
      latestByMistake.set(item.mistakeId, { allCorrect: current.allCorrect && isCorrect, anyWrong: current.anyWrong || !isCorrect });

      db.prepare('UPDATE remediation_session_items SET childAnswer = ?, isCorrect = ?, answeredAt = ? WHERE id = ?')
        .run(childAnswer, isCorrect ? 1 : 0, answeredAt, item.id);

      return {
        id: `kordamine-${item.id}`,
        mistakeId: item.mistakeId,
        rendererType: question.rendererType,
        question: question.promptText,
        image: question.promptImage,
        word: question.targetWord,
        text: question.readingText,
        userAnswer: childAnswer,
        correctAnswer: 0,
        correctAnswerText: question.correctAnswerLabel,
        isCorrect,
        // What the review screens use to decide how to show the answer, so it
        // has to describe how the child actually answered.
        kind: question.rendererType === 'math_numeric'
          ? 'numeric' as const
          : question.rendererType === 'math_text_answer'
          ? 'text' as const
          : question.rendererType === 'ordering_sequence' ? 'ordering' as const : 'choice' as const,
        choiceOptions: question.choices,
        clockHour: question.clockHour,
        clockMinutes: question.clockMinutes,
        expectedUnit: question.expectedUnit
      };
    });

    const score = historyQuestions.filter((question) => question.isCorrect).length;
    const createdAt = nowIso();
    const attemptId = insertRemediationAttemptV2({
      learner: input.learner,
      sessionId: input.sessionId,
      questionCount: items.length,
      createdAt,
      score,
      elapsedSeconds: Math.max(0, Math.floor(input.elapsedSeconds || 0)),
      questionsJson: JSON.stringify(historyQuestions)
    });

    // Spaced: a right answer counts once per app day and schedules the next
    // review (REMEDIATION_REVIEW_INTERVAL_DAYS); right on the last one, the
    // mistake is learned. A wrong answer starts the schedule again.
    const reviewDay = remediationCompletionDate(createdAt);
    let resolvedCount = 0;
    let comebackCount = 0;
    for (const [mistakeId, state] of latestByMistake.entries()) {
      if (state.allCorrect) {
        const row = db.prepare('SELECT reviewCorrectCount, lastCorrectReviewDate FROM mistake_pool WHERE id = ?').get(mistakeId) as { reviewCorrectCount: number; lastCorrectReviewDate: string | null } | undefined;
        if (!row) continue;
        const days = row.lastCorrectReviewDate === reviewDay ? row.reviewCorrectCount : row.reviewCorrectCount + 1;
        if (days >= REMEDIATION_CORRECT_DAYS_TO_CLEAR) {
          const result = db.prepare(`
            UPDATE mistake_pool
            SET status = 'resolved', reviewCorrectCount = ?, lastCorrectReviewDate = ?, resolvedAt = ?, resolvedByAttemptId = ?, lastReviewedAt = ?, updatedAt = ?
            WHERE id = ?
          `).run(days, reviewDay, createdAt, attemptId, createdAt, createdAt, mistakeId);
          if (result.changes > 0) resolvedCount += 1;
        } else {
          db.prepare(`
            UPDATE mistake_pool
            SET reviewCorrectCount = ?, lastCorrectReviewDate = ?, lastReviewedAt = ?, updatedAt = ?
            WHERE id = ?
          `).run(days, reviewDay, createdAt, createdAt, mistakeId);
          comebackCount += 1;
        }
      } else if (state.anyWrong) {
        db.prepare(`
          UPDATE mistake_pool
          SET status = 'open', reviewWrongCount = reviewWrongCount + 1, reviewCorrectCount = 0, lastCorrectReviewDate = NULL, lastReviewedAt = ?, lastWrongAt = ?, updatedAt = ?
          WHERE id = ?
        `).run(createdAt, createdAt, createdAt, mistakeId);
      }
    }

    db.prepare(`
      UPDATE remediation_sessions
      SET completedAt = ?, score = ?, historyAttemptId = ?, metadataJson = ?
      WHERE id = ?
    `).run(createdAt, score, attemptId, JSON.stringify({ resolvedCount, comebackCount }), input.sessionId);

    // Settled by the same canonical v2 projection as every other exercise, so
    // Kordamine shares the one daily cap, decay and streak with them (SRV-06).
    // The leaderboard is refreshed for the attempt's own day inside this
    // transaction, so a failure rolls the whole submission back instead of
    // leaving a counted attempt with a stale standing.
    settleServerAttempt(input.learner, attemptId, remediationCompletionDate(createdAt));
    const reward = remediationRewardV2(attemptId);
    db.prepare('UPDATE remediation_sessions SET earnedStars = ? WHERE id = ?').run(reward?.awardedAmount ?? 0, input.sessionId);
    return { historyAttemptId: attemptId, score, questionCount: items.length, reward, resolvedCount, comebackCount };
  });

  return tx();
}

// --- Reward settlement (protocol v2) ---------------------------------------
//
// Kordamine used to insert a protocol-v1 attempt and settle it with the legacy
// v1 study-reward engine (since removed), whose daily cap only counted other v1
// ledger rows, while every other exercise is protocol v2. The two caps — and
// the two streak bonuses — therefore applied side by side. A completion is now
// a protocol-v2 row settled by applyRewardProjectionV2, exactly like the
// vocabulary test attempt (server/vocabulary/sessions.ts).
//
// Sessions completed before this change keep their v1 attempt untouched: the v2
// projection only reads protocolVersion = 2 rows, so their study_exercise /
// streak_bonus / reward_streak ledger rows and study_attempt_rewards rows keep
// exactly the stars they were paid.

export const REMEDIATION_RUNNER_ID = 'remediation';

// The same key the v1 engine used for decay, so "the n-th Kordamine today"
// still decays as one exercise.
export function remediationExerciseId(learner: Learner) {
  return exerciseKeyForAttempt(learner, 'Kordamine', 'kordamine');
}

function remediationCompletionDate(createdAt: string) {
  return isoToAppDate(createdAt) ?? createdAt.slice(0, 10);
}

function insertRemediationAttemptV2(input: {
  learner: Learner;
  sessionId: number;
  questionCount: number;
  createdAt: string;
  score: number;
  elapsedSeconds: number;
  questionsJson: string;
}) {
  // Server-timed: the completion is "now", so every timestamp is the same and
  // the clock needs no correction.
  return insertServerAttempt({
    learner: input.learner,
    createdAt: input.createdAt,
    completionDate: remediationCompletionDate(input.createdAt),
    category: 'Kordamine',
    subject: 'kordamine',
    topic: 'kordamine',
    exerciseId: remediationExerciseId(input.learner),
    clientAttemptId: `remediation:${input.sessionId}`,
    questionCount: input.questionCount,
    score: input.score,
    elapsedSeconds: input.elapsedSeconds,
    questionsJson: input.questionsJson,
    runnerId: REMEDIATION_RUNNER_ID
  });
}

export type RemediationReward = {
  awardedAmount: number;
  balanceAfter: number;
  capReached: boolean;
};

// What the result screen shows: the attempt's whole canonical total (study plus
// any streak / rule component it owns — the same figure the history list
// shows), and whether the shared daily cap is what held its study stars back.
function remediationRewardV2(attemptId: number): RemediationReward | null {
  const summary = getCanonicalRewardSummary(attemptId);
  if (!summary) return null;
  const attempt = db.prepare(`
    SELECT learner, score, questionCount, completionDate, rewardPolicyVersion, runnerId, exerciseId, effectiveCompletedAt, topic
    FROM attempts WHERE id = ?
  `).get(attemptId) as {
    learner: Learner; score: number; questionCount: number; completionDate: string; rewardPolicyVersion: string;
    runnerId: string; exerciseId: string; effectiveCompletedAt: string; topic: string | null;
  };
  const policy = rewardPolicyByVersion(attempt.rewardPolicyVersion);
  let capReached = false;
  if (policy && policy.learning.learningPointsEnabled && attempt.questionCount > 0 &&
    attempt.score / attempt.questionCount >= policy.learning.minimumScorePercent) {
    // The decay position the projection used: this exercise's eligible
    // attempts on the same day, up to and including this one.
    const { position } = db.prepare(`
      SELECT COUNT(*) AS position FROM attempts
      WHERE learner = ? AND protocolVersion = 2 AND rewardSettlementStatus = 'eligible'
        AND completionDate = ? AND runnerId = ? AND exerciseId = ?
        AND (effectiveCompletedAt < ? OR (effectiveCompletedAt = ? AND id <= ?))
    `).get(attempt.learner, attempt.completionDate, attempt.runnerId, attempt.exerciseId,
      attempt.effectiveCompletedAt, attempt.effectiveCompletedAt, attemptId) as { position: number };
    const base = Math.max(policy.learning.minimumValue, policy.learning.baseValue - policy.learning.decayStep * (Math.max(1, position) - 1));
    // The score tier (B8) lowers the value on purpose; only the cap counts here.
    capReached = summary.study < Math.round(base * studyValueFactor(policy, attempt) * 100) / 100;
  }
  return { awardedAmount: summary.total, balanceAfter: getBalance(attempt.learner), capReached };
}

function savedRemediationReward(attemptId: number): RemediationReward | null {
  const row = db.prepare('SELECT protocolVersion FROM attempts WHERE id = ?').get(attemptId) as { protocolVersion: number } | undefined;
  if (!row) return null;
  if (row.protocolVersion === 2) return remediationRewardV2(attemptId);
  // A session completed before the move to v2: read its legacy reward, never
  // award it again.
  const legacy = getStudyReward(attemptId);
  return legacy ? { awardedAmount: legacy.awardedAmount, balanceAfter: legacy.balanceAfter, capReached: legacy.capReached } : null;
}
