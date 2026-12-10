import db from '@/lib/db';
import { addAppDays, appDateRange, startOfAppWeek } from '@/lib/appDate';
import { AwardedStreakReward, getStreakRewardsForAttempt } from '@/lib/rewardRules';
import { frozenDates } from '@/lib/streakFreeze';
import { studyDates } from '@/lib/studyDays';
import { getBalance, Learner, nowIso, todayDateString } from '@/lib/tasks';
import { ensureCurrentRewardPolicy } from '@/lib/server/rewards/policy';

export type LearningPointSettings = {
  baseValue: number;
  decayStep: number;
  minimumValue: number;
  dailyCap: number;
  streakIntervalDays: number;
  streakBonusAmount: number;
  learningPointsEnabled: boolean;
  streakBonusEnabled: boolean;
};

export type StudyReward = {
  attemptId: number;
  learner: Learner;
  exerciseKey: string;
  score: number;
  questionCount: number;
  scorePercent: number;
  baseValueBeforeScore: number;
  earnedBeforeCap: number;
  awardedAmount: number;
  dailyCap: number;
  dailyLearningEarnedBefore: number;
  dailyLearningEarnedAfter: number;
  decayAttemptNumberToday: number;
  ledgerEntryId: number | null;
  streakLength: number;
  streakBonusAmount: number;
  streakBonusAwarded: boolean;
  streakRewards: AwardedStreakReward[];
  balanceAfter: number;
  capReached: boolean;
};

type StudyRewardMetadata = {
  settings?: LearningPointSettings;
  balanceAfterAward?: number;
};

type LearningPointSettingsRow = Omit<LearningPointSettings, 'learningPointsEnabled' | 'streakBonusEnabled'> & {
  learningPointsEnabled: number;
  streakBonusEnabled: number;
};

const DEFAULT_SETTINGS: LearningPointSettings = {
  baseValue: 1,
  decayStep: 0.1,
  minimumValue: 0,
  dailyCap: 10,
  streakIntervalDays: 7,
  streakBonusAmount: 1,
  learningPointsEnabled: true,
  streakBonusEnabled: true
};

const KEY_BY_CATEGORY: Record<string, string> = {
  'Inglise keel - sprint': 'kiur.english.sprint',
  'Teisendamine': 'kiur.math.teisendamine',
  'Võrdlemine': 'kiur.math.vordlemine',
  'Järjestamine': 'kiur.math.jarjestamine',
  'Arvutamine': 'kiur.math.arvutamine',
  'Puuduv arv': 'kiur.math.puuduv-arv',
  'Ümbermõõt': 'kiur.math.umbermoot',
  'Tekstülesanded': 'kiur.math.tekstulesanded',
  'Segaharjutus': 'kiur.math.segaharjutus',
  'Arvutamine 10 piires': 'kirsi.math.arvutamine-10',
  'Arvutamine 20 piires': 'kirsi.math.arvutamine-20',
  'Suurem või väiksem kuni 100': 'kirsi.math.suurem-vaiksem-100',
  'Segaülesanded': 'kirsi.math.segaulesanded',
  'Loendamine': 'kirsi.math.counting-20',
  'Lugemine - pilt ja sõna': 'kirsi.reading.pilt-ja-sona',
  'Lugemine - esimene häälik': 'kirsi.reading.esimene-haalik',
  'Lugemine - loe ja vasta': 'kiur.reading.loe-ja-vasta',
  'Korrutamine': 'kiur.math.multiplication',
  // Without this, Loodusõpetus fell through to the generic tail and became
  // 'kiur.math.loodusopetus' — a working but wrong bucket that named a science
  // exercise as maths, both here and in mistake_pool.exerciseKey.
  'Loodusõpetus': 'kiur.science.loodusopetus'
};

const KEY_BY_TOPIC: Record<string, string> = {
  'mootuhikud-pikkused': 'kiur.math.mootuhikud',
  'pikkused': 'kiur.math.mootuhikud',
  'jagamine-kahekohaline-uhekohaline': 'kiur.math.jagamine',
  'arvud-10000-piires': 'kiur.math.arvud-10000',
  'arvud-10000': 'kiur.math.arvud-10000',
  'ring-ja-ringjoon': 'kiur.math.ring',
  'mustrid': 'kiur.math.mustrid',
  'korrutamine': 'kiur.math.multiplication'
};

export function getLearningPointSettings(): LearningPointSettings {
  const row = db.prepare('SELECT * FROM learning_point_settings WHERE id = 1').get() as LearningPointSettingsRow | undefined;
  if (!row) return DEFAULT_SETTINGS;
  return {
    baseValue: row.baseValue,
    decayStep: row.decayStep,
    minimumValue: row.minimumValue,
    dailyCap: row.dailyCap,
    streakIntervalDays: row.streakIntervalDays,
    streakBonusAmount: row.streakBonusAmount,
    learningPointsEnabled: Boolean(row.learningPointsEnabled),
    streakBonusEnabled: Boolean(row.streakBonusEnabled)
  };
}

export function updateLearningPointSettings(input: LearningPointSettings) {
  const settings = {
    baseValue: Number(input.baseValue),
    decayStep: Number(input.decayStep),
    minimumValue: Number(input.minimumValue),
    dailyCap: Number(input.dailyCap),
    streakIntervalDays: Number(input.streakIntervalDays),
    streakBonusAmount: Number(input.streakBonusAmount),
    learningPointsEnabled: Boolean(input.learningPointsEnabled),
    streakBonusEnabled: Boolean(input.streakBonusEnabled)
  };
  if (settings.baseValue < 0 || settings.baseValue > 20) throw new Error('Algväärtus peab olema 0-20.');
  if (settings.decayStep < 0 || settings.decayStep > settings.baseValue) throw new Error('Vähenemine peab olema 0 kuni algväärtus.');
  if (settings.minimumValue < 0 || settings.minimumValue > settings.baseValue) throw new Error('Miinimum peab olema 0 kuni algväärtus.');
  if (settings.dailyCap < 0 || settings.dailyCap > 100) throw new Error('Päevane piir peab olema 0-100.');
  if (!Number.isInteger(settings.streakIntervalDays) || settings.streakIntervalDays < 1 || settings.streakIntervalDays > 365) throw new Error('Seeriaboonuse samm peab olema 1-365.');
  if (settings.streakBonusAmount < 0 || settings.streakBonusAmount > 100) throw new Error('Seeriaboonus peab olema 0-100.');

  db.prepare(`
    INSERT INTO learning_point_settings (id, baseValue, decayStep, minimumValue, dailyCap, streakIntervalDays, streakBonusAmount, learningPointsEnabled, streakBonusEnabled, updatedAt)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      baseValue = excluded.baseValue,
      decayStep = excluded.decayStep,
      minimumValue = excluded.minimumValue,
      dailyCap = excluded.dailyCap,
      streakIntervalDays = excluded.streakIntervalDays,
      streakBonusAmount = excluded.streakBonusAmount,
      learningPointsEnabled = excluded.learningPointsEnabled,
      streakBonusEnabled = excluded.streakBonusEnabled,
      updatedAt = excluded.updatedAt
  `).run(settings.baseValue, settings.decayStep, settings.minimumValue, settings.dailyCap, settings.streakIntervalDays, settings.streakBonusAmount, settings.learningPointsEnabled ? 1 : 0, settings.streakBonusEnabled ? 1 : 0, nowIso());
  // Policy snapshots are immutable: changing settings mints a new content-hash
  // instead of changing the policy attached to an in-flight/offline session.
  ensureCurrentRewardPolicy();
}

export function exerciseKeyForAttempt(learner: Learner, category: string, topic?: string | null) {
  if (topic === 'kordamine' || category === 'Kordamine') return `${learner}.remediation.mixed`;
  if (learner === 'kiur' && topic === 'sprint') return 'kiur.english.sprint';
  if (learner === 'kiur' && topic === 'sonavara') return 'kiur.english.vocabulary';
  // The workbook test after a vocabulary unit (lisatest) belongs to the same exercise.
  if (learner === 'kiur' && topic === 'lisatest') return 'kiur.english.vocabulary';
  if (learner === 'kiur' && topic === 'loe-ja-vasta') return 'kiur.reading.loe-ja-vasta';
  if (learner === 'kiur' && topic === 'korrutamine') return 'kiur.math.multiplication';
  if (learner === 'kiur' && topic === 'tekstulesanded') return 'kiur.math.tekstulesanded';
  if (learner === 'kirsi' && topic === 'pilt-ja-sona') return 'kirsi.reading.pilt-ja-sona';
  if (learner === 'kirsi' && topic === 'esimene-haalik') return 'kirsi.reading.esimene-haalik';
  if (learner === 'kirsi' && topic === 'loendamine') return 'kirsi.math.counting-20';
  if (topic === 'nuputamine') return `${learner}.logic.nuputamine`;
  if (learner === 'kiur' && topic && KEY_BY_TOPIC[topic]) return `${KEY_BY_TOPIC[topic]}.${category.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'harjutus'}`;
  const key = KEY_BY_CATEGORY[category];
  if (key) return key;
  return `${learner}.math.${category.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'harjutus'}`;
}

function countLearningStreakFrom(dates: Set<string>, startDate: string, frozen: Set<string> = new Set()) {
  let streak = 0;
  for (let day = startDate; dates.has(day) || frozen.has(day); day = addAppDays(day, -1)) streak += 1;
  return streak;
}

export function getCurrentLearningStreak(learner: Learner, today = todayDateString()) {
  return countLearningStreakFrom(studyDates(learner), today);
}

// Counts distinct study days in the current Monday-Sunday week. A new Monday
// naturally starts at zero, which keeps the weekly achievement current.
export function getLearningDaysThisWeek(learner: Learner, today = todayDateString(), knownStudyDates?: Set<string>) {
  const dates = knownStudyDates ?? studyDates(learner);
  return appDateRange(startOfAppWeek(today), today).filter((day) => dates.has(day)).length;
}

// The streak the child is shown. It counts the same passing days the reward
// projection pays its streak bonus and streak rules over (passingDays.ts), and
// it is the ONLY streak that also counts frozen days: the projection and
// getLearningDaysThisWeek stay freeze-free, so a bought freeze can never buy
// stars or the perfect-week achievement.
export function getActiveLearningStreak(learner: Learner, today = todayDateString(), knownStudyDates?: Set<string>) {
  const dates = knownStudyDates ?? studyDates(learner);
  const frozen = frozenDates(learner);
  const todayStreak = countLearningStreakFrom(dates, today, frozen);
  if (todayStreak > 0) return todayStreak;
  return countLearningStreakFrom(dates, addAppDays(today, -1), frozen);
}

export function getStudyReward(attemptId: number): StudyReward | null {
  const row = db.prepare(`
    SELECT r.*, COALESCE(b.amount, 0) as streakBonusAmount
    FROM study_attempt_rewards r
    LEFT JOIN streak_bonus_awards b ON b.attemptId = r.attemptId
    WHERE r.attemptId = ?
  `).get(attemptId) as (Omit<StudyReward, 'streakLength' | 'streakBonusAwarded' | 'balanceAfter' | 'capReached'> & { streakBonusAmount: number; metadataJson?: string | null }) | undefined;
  if (!row) return null;
  const learner = row.learner as Learner;
  let metadata: StudyRewardMetadata = {};
  if (typeof row.metadataJson === 'string') {
    try {
      metadata = JSON.parse(row.metadataJson) as StudyRewardMetadata;
    } catch {
      metadata = {};
    }
  }
  return {
    ...row,
    learner,
    streakLength: getCurrentLearningStreak(learner, todayDateString()),
    streakBonusAmount: row.streakBonusAmount || 0,
    streakBonusAwarded: Boolean(row.streakBonusAmount),
    streakRewards: getStreakRewardsForAttempt(attemptId),
    balanceAfter: typeof metadata.balanceAfterAward === 'number' ? metadata.balanceAfterAward : getBalance(learner),
    capReached: row.earnedBeforeCap > row.awardedAmount
  };
}
