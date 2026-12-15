import { generateKirsiSession } from '@/lib/exercises/kirsiMath';
import { generateKiurMathSession } from '@/lib/exercises/kiurMath';
import { isMathGeneratorAtLeast, isSupportedMathGeneratorVersion, MATH_GENERATOR_VERSION_V5 } from '@/lib/exercises/mathGeneratorVersion';
import { isDifficulty } from '@/lib/mathDifficulty';
import { ENGLISH_VOCABULARY } from '@/lib/englishVocabulary';
import { KIRSI_FIRST_SOUND_TASKS } from '@/lib/kirsiFirstSoundTasks';
import { kirsiPictureWordQuestions, KIRSI_READING_PAIRS } from '@/lib/kirsiReadingPairs';
import { KIUR_READING_TASKS } from '@/lib/kiurReadingTasks';
import { generateLogicSession, isLogicGeneratorVersion, LOGIC_QUESTION_COUNT } from '@/lib/logic/puzzles';
import { FORMER_SCIENCE_MATCHES, LOODUSOPETUS_TASKS } from '@/lib/loodusopetus/tasks';
import { isChoiceTask, type ScienceTask } from '@/lib/loodusopetus/types';
import type { Difficulty, GeneratedQuestion } from '@/lib/types';
import { verifyGeneratedMathAnswer } from '@/lib/shared/answerVerification';
import { plainTextKey } from '@/lib/shared/answerNormalize';

type ResultRow = Record<string, unknown>;

export type VerifiableAttempt = {
  runnerId: string;
  learner: 'kiur' | 'kirsi';
  subject: string;
  topic: string;
  category: string;
  difficulty: string;
  seed: number | string;
  // The generator version stamped on the attempt. Required by the maths
  // runner's replay; the fixed-dataset runners ignore it.
  generatorVersion: string;
  questionIds: string[];
  questions: unknown[];
};

export type VerifiedScore = {
  score: number;
  questionCount: number;
  isCorrect: boolean[];
  // Nuputamine: each question's options, solution and drawing as replayed from
  // the seed, stored in place of the phone's copy.
  canonicalQuestions?: Record<string, unknown>[];
};

export class AttemptContractError extends Error {
  readonly code = 'question_contract_mismatch';
}

function row(value: unknown): ResultRow {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new AttemptContractError('Question result must be an object.');
  return value as ResultRow;
}

function normalize(value: unknown) {
  return plainTextKey(value, 'NFKC', 'et');
}

function answerOf(result: ResultRow) {
  return result.userAnswer ?? result.selectedAnswer ?? result.selectedLetter ?? result.selectedWord ?? result.answer ?? '';
}

function uniqueQuestionIds(input: VerifiableAttempt) {
  if (input.questionIds.length !== input.questions.length || input.questionIds.length === 0) {
    throw new AttemptContractError('questionIds must match the question result count.');
  }
  if (new Set(input.questionIds).size !== input.questionIds.length) throw new AttemptContractError('Duplicate question IDs are not allowed.');
  input.questions.forEach((question, index) => {
    if (String(row(question).id ?? '') !== input.questionIds[index]) throw new AttemptContractError(`Question ID mismatch at position ${index}.`);
  });
}

function numberSeed(value: number | string) {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) throw new AttemptContractError('Runner seed is invalid.');
  return parsed;
}

function verifyMathQuestion(expected: GeneratedQuestion, actual: ResultRow) {
  if (actual.id !== expected.id || actual.question !== expected.question) throw new AttemptContractError(`Generated question ${expected.id} does not match its immutable contract.`);
  return verifyGeneratedMathAnswer(expected, answerOf(actual));
}

// The attempt is re-generated with the generator version it was made with, so
// an attempt (or a paused run) from before a generator change still verifies
// after it. A version this server cannot replay is a contract error.
function verifyMath(input: VerifiableAttempt) {
  const count = input.questions.length;
  const seed = numberSeed(input.seed);
  const version = input.generatorVersion;
  if (!isSupportedMathGeneratorVersion(version)) throw new AttemptContractError(`Unsupported math generator version: ${String(version)}`);
  // v5 generates by difficulty (adaptive levels); only the three levels exist.
  if (input.learner === 'kiur' && isMathGeneratorAtLeast(version, MATH_GENERATOR_VERSION_V5) && !isDifficulty(input.difficulty)) {
    throw new AttemptContractError(`Unsupported difficulty: ${String(input.difficulty)}`);
  }
  const expected = input.learner === 'kirsi'
    ? generateKirsiSession(input.category as Parameters<typeof generateKirsiSession>[0], count, seed, version)
    : generateKiurMathSession(input.topic, input.category, input.difficulty as Difficulty, count, seed, version);
  if (expected.length !== count) throw new AttemptContractError('Generator returned an unexpected question count.');
  return expected.map((question, index) => verifyMathQuestion(question, row(input.questions[index])));
}

function verifyKiurReading(input: VerifiableAttempt) {
  const contracts = new Map(KIUR_READING_TASKS.map((task) => [task.id, task]));
  return input.questions.map((question, index) => {
    const actual = row(question);
    const expected = contracts.get(input.questionIds[index]);
    if (!expected || actual.question !== expected.question) throw new AttemptContractError(`Unknown reading task ${input.questionIds[index]}.`);
    return normalize(answerOf(actual)) === normalize(expected.correctAnswer);
  });
}

function verifyFirstSound(input: VerifiableAttempt) {
  const contracts = new Map(KIRSI_FIRST_SOUND_TASKS.map((task) => [task.id, task]));
  return input.questions.map((question, index) => {
    const expected = contracts.get(input.questionIds[index]);
    if (!expected) throw new AttemptContractError(`Unknown first-sound task ${input.questionIds[index]}.`);
    return normalize(answerOf(row(question))) === normalize(expected.correctLetter);
  });
}

function sameStringMap(actual: unknown, expected: Record<string, string>) {
  if (typeof actual !== 'object' || actual === null || Array.isArray(actual)) return false;
  const entries = Object.entries(actual as Record<string, unknown>);
  const expectedEntries = Object.entries(expected);
  return entries.length === expectedEntries.length && expectedEntries.every(([key, value]) => normalize((actual as Record<string, unknown>)[key]) === normalize(value));
}

function expectedScienceGroups(task: Extract<ScienceTask, { type: 'sort' }>) {
  const result: Record<string, string> = {};
  for (const [group, items] of Object.entries(task.correctGroups)) for (const item of items) result[item] = group;
  return result;
}

function verifyScience(input: VerifiableAttempt) {
  const contracts = new Map(LOODUSOPETUS_TASKS.map((task) => [task.id, task]));
  return input.questions.map((question, index) => {
    const actual = row(question);
    const expected = contracts.get(input.questionIds[index]);
    if (!expected || actual.type !== expected.type) throw new AttemptContractError(`Unknown science task ${input.questionIds[index]}.`);
    if (isChoiceTask(expected)) return actual.selectedChoiceId === expected.correctAnswer;
    if (expected.type === 'sort') return sameStringMap(actual.selectedGroups, expectedScienceGroups(expected));
    if (expected.type === 'match') {
      return [expected.correctMatches, ...(FORMER_SCIENCE_MATCHES[expected.id] ?? [])]
        .some((key) => sameStringMap(actual.selectedMatches, key));
    }
    return false;
  });
}

function verifyPictureWords(input: VerifiableAttempt) {
  const contracts = new Map(KIRSI_READING_PAIRS.map((pair) => [pair.id, pair]));
  return input.questions.map((question, index) => {
    const actual = row(question);
    const vocabularyId = input.questionIds[index].split(':').at(-1);
    const expected = vocabularyId ? contracts.get(vocabularyId) : undefined;
    if (!expected || (actual.vocabularyId !== undefined && actual.vocabularyId !== vocabularyId) || !kirsiPictureWordQuestions(expected).includes(String(actual.question))) throw new AttemptContractError(`Unknown picture-word task ${input.questionIds[index]}.`);
    return normalize(actual.selectedWord ?? answerOf(actual)) === normalize(expected.word);
  });
}

function verifyEnglish(input: VerifiableAttempt) {
  const contracts = new Map(ENGLISH_VOCABULARY.map((word) => [word.id, word]));
  return input.questions.map((question, index) => {
    const actual = row(question);
    const vocabularyId = input.questionIds[index].split(':').at(-1);
    const expected = vocabularyId ? contracts.get(vocabularyId) : undefined;
    // The currently supported immutable runner contract is English prompt ->
    // Estonian response.  Direction is not client-selectable.
    if (!expected || (actual.vocabularyId !== undefined && actual.vocabularyId !== vocabularyId) || (actual.direction !== undefined && actual.direction !== 'en-et') || actual.question !== expected.english) throw new AttemptContractError(`Unknown English vocabulary item ${input.questionIds[index]}.`);
    const answer = normalize(answerOf(actual));
    return [expected.estonian, ...(expected.formerEstonian ?? [])].some((label) => normalize(label) === answer);
  });
}

// Nuputamine is replayed from the seed like maths: the server builds the same
// puzzles and scores the chosen option itself.
// The run is replayed with the generator version it was made with. The saved
// options, solution and drawing are replaced by the replayed ones, so the
// result screens show the puzzle that was scored, not the phone's copy of it.
function verifyLogic(input: VerifiableAttempt): { correctness: boolean[]; canonicalQuestions: Record<string, unknown>[] } {
  if (!isLogicGeneratorVersion(input.generatorVersion)) throw new AttemptContractError(`Unsupported logic generator version: ${String(input.generatorVersion)}`);
  if (input.questions.length !== LOGIC_QUESTION_COUNT) throw new AttemptContractError('Unexpected logic puzzle count.');
  const expected = generateLogicSession(input.learner, numberSeed(input.seed), LOGIC_QUESTION_COUNT, input.generatorVersion);
  const correctness = expected.map((puzzle, index) => {
    const actual = row(input.questions[index]);
    if (actual.id !== puzzle.id || actual.question !== puzzle.prompt) throw new AttemptContractError(`Generated puzzle ${puzzle.id} does not match its immutable contract.`);
    return String(answerOf(actual)) === puzzle.options[puzzle.correctIndex];
  });
  const canonicalQuestions = expected.map((puzzle) => ({
    id: puzzle.id,
    question: puzzle.prompt,
    kind: 'choice',
    type: 'logic',
    choiceOptions: puzzle.options,
    correctAnswer: puzzle.correctIndex,
    explanation: puzzle.explanation,
    logicVisual: puzzle.visual
  }));
  return { correctness, canonicalQuestions };
}

export function recomputeScore(input: VerifiableAttempt): VerifiedScore {
  uniqueQuestionIds(input);
  let correctness: boolean[];
  let canonicalQuestions: Record<string, unknown>[] | undefined;
  if (input.runnerId.includes('math')) correctness = verifyMath(input);
  else if (input.runnerId === 'kiur-reading') correctness = verifyKiurReading(input);
  else if (input.runnerId === 'kirsi-first-sound') correctness = verifyFirstSound(input);
  else if (input.runnerId === 'kirsi-picture-word') correctness = verifyPictureWords(input);
  else if (input.runnerId === 'kiur-logic' || input.runnerId === 'kirsi-logic') ({ correctness, canonicalQuestions } = verifyLogic(input));
  else if (input.runnerId === 'kiur-science') correctness = verifyScience(input);
  else if (input.runnerId === 'kiur-english-sprint' || input.runnerId === 'kiur-english-practice') correctness = verifyEnglish(input);
  else throw new AttemptContractError(`Unsupported runner contract: ${input.runnerId}`);
  return {
    score: correctness.filter(Boolean).length,
    questionCount: correctness.length,
    isCorrect: correctness,
    ...(canonicalQuestions ? { canonicalQuestions } : {})
  };
}
