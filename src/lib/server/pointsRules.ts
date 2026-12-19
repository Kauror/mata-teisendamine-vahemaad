import db from '@/lib/db';
import { formatStars } from '@/lib/formatStars';
import { questionWord } from '@/lib/history';
import { getMonthlyPrizeStars } from '@/lib/monthlyCompetition';
import { getTeamGoalSettings } from '@/lib/teamGoal';
import { activeCompetition } from '@/lib/server/kaardimang/competition';
import { hasActiveLearningExercise } from '@/lib/learningExercises';
import { KORRUTUSMANG_EXERCISE_ID } from '@/lib/korrutusmang/exercise';
import { getSettings as korrutusmangSettings } from '@/lib/server/korrutusmang/game';
import { snapshotCurrentRewardPolicy } from '@/lib/server/rewards/policy';
import { parseSelectedWeekdays } from '@/lib/shared/taskProjection';
import { todayDateString, type AssignmentMode, type RecurrenceType } from '@/lib/tasks';
import { CHILD_PROFILES } from '@/lib/profiles';

// "Mille eest tähti saab" on the home page (Kaur, 21.10). It is built from the
// live settings on every request, so it changes by itself when the parent edits
// learning points, adds a streak rule, a daily task or the monthly prize.
//
// Every point_ledger source that EARNS stars must appear here; pointsRules.test
// fails when code inserts (INSERT or INSERT OR …) a source not listed below.
export const EARNING_LEDGER_SOURCES = {
  // Protocol-v2 exercise stars: study, the streak bonus and streak rules in one row each.
  reward_v2: 'harjutused',
  study_exercise: 'harjutused',
  streak_bonus: 'jarjest',
  reward_streak: 'jarjest',
  real_world_task: 'tegevused',
  daily_task_bonus: 'tegevused',
  monthly_trophy_prize: 'kuu',
  kaardimang_prize: 'kaardimang',
  korrutusmang_prize: 'korrutusmang',
  team_goal: 'koos',
  point_gift: 'vanem',
  manual_adjustment: 'vanem'
} as const;
// Sources that only spend stars: not "how to earn" rules.
export const SPENDING_LEDGER_SOURCES = ['store_purchase', 'streak_freeze', 'sticker_purchase', 'sticker_gift'] as const;

export type PointsRuleSection = { id: string; title: string; lines: string[] };

const stars = (value: number) => `${formatStars(value)} ⭐`;
const WEEKDAYS = ['', 'E', 'T', 'K', 'N', 'R', 'L', 'P'];

function who(mode: AssignmentMode) {
  if (mode === 'kiur') return 'Kiur';
  if (mode === 'kirsi') return 'Kirsi';
  if (mode === 'first_completer') return 'kes jõuab esimesena';
  return 'mõlemad';
}

function when(template: { recurrenceType: RecurrenceType; selectedWeekdaysJson: string | null; onceDate: string | null }) {
  if (template.recurrenceType === 'daily') return 'iga päev';
  if (template.recurrenceType === 'weekdays') return 'tööpäeviti';
  if (template.recurrenceType === 'weekends') return 'nädalavahetusel';
  if (template.recurrenceType === 'once') return template.onceDate ? `${template.onceDate.slice(8, 10)}.${template.onceDate.slice(5, 7)}` : 'üks kord';
  return parseSelectedWeekdays(template.selectedWeekdaysJson).map((day) => WEEKDAYS[day]).join(', ');
}

function learningSection(): PointsRuleSection {
  const { learning } = snapshotCurrentRewardPolicy();
  if (!learning.learningPointsEnabled) {
    return { id: 'harjutused', title: '📚 Harjutused', lines: ['Harjutustest praegu tähti ei saa.'] };
  }
  const minimum = Math.round(learning.minimumScorePercent * 100);
  const tiers = learning.scoreTiers;
  const lines = tiers
    ? [
      `Iga tehtud harjutus annab ${stars(learning.baseValue)}, kui vähemalt ${Math.round(tiers.fullValueScorePercent * 100)}% vastustest on õiged.`,
      `Kui õigeid on ${minimum}–${Math.round(tiers.fullValueScorePercent * 100) - 1}%, annab harjutus ${tiers.partialValueFactor === 0.5 ? 'poole sellest' : stars(learning.baseValue * tiers.partialValueFactor)}. Alla ${minimum}% tähti ei anna.`
    ]
    : [`Iga tehtud harjutus annab ${stars(learning.baseValue)}, kui vähemalt ${minimum}% vastustest on õiged.`];
  if (learning.decayStep > 0) {
    lines.push(`Sama harjutus samal päeval uuesti: iga kord ${stars(learning.decayStep)} vähem${learning.minimumValue > 0 ? `, aga vähemalt ${stars(learning.minimumValue)}` : ''}.`);
  }
  if (learning.expectedQuestionCounts) {
    // The Kordamine line follows the live policy: from 5.12 a short round is
    // scaled against REMEDIATION_RUNNER_ID's expected count.
    const kordamine = learning.expectedQuestionCounts.remediation;
    lines.push(kordamine
      ? `Kui harjutuses on tavalisest vähem küsimusi, annab see tähti küsimuste arvu järgi vähem. Kordamine annab täie väärtuse, kui selles on vähemalt ${kordamine} ${questionWord(kordamine)}.`
      : 'Kui harjutuses on tavalisest vähem küsimusi, annab see tähti küsimuste arvu järgi vähem. Kordamine annab alati täie väärtuse.');
  }
  lines.push(`Harjutustest saab päevas kokku kuni ${stars(learning.dailyCap)}.`);
  if (learning.uncappedRunnerIds?.length) {
    lines.push('Inglise kontrolltöö tähed tulevad sellele lisaks: need ei loe päevase piiri sisse.');
  }
  lines.push('Loodusõpetuse õpik ja inglise sõnavara: tähed tulevad läbitud testi eest. Lugemine ja harjutamine on ajaloos näha, aga tähti ei anna.');
  lines.push('Inglise sprint loeb, kui tulemus on vähemalt pool senisest rekordist.');
  return { id: 'harjutused', title: '📚 Harjutused', lines };
}

function streakSection(): PointsRuleSection | null {
  const { learning, rules } = snapshotCurrentRewardPolicy();
  const lines: string[] = [];
  if (learning.learningPointsEnabled && learning.streakBonusEnabled && learning.streakBonusAmount > 0) {
    lines.push(`Iga ${learning.streakIntervalDays}. päev järjest harjutades: +${stars(learning.streakBonusAmount)}.`);
  }
  for (const rule of [...rules].sort((left, right) => left.thresholdDays - right.thresholdDays)) {
    const scope = rule.learnerScope === 'both' ? '' : ` (${CHILD_PROFILES[rule.learnerScope].name})`;
    lines.push(`${rule.thresholdDays} päeva järjest harjutatud${scope}: +${stars(rule.rewardStars)}.`);
  }
  return lines.length ? { id: 'jarjest', title: '🔥 Päevad järjest', lines } : null;
}

type TemplateRow = {
  title: string;
  points: number;
  assignmentMode: AssignmentMode;
  recurrenceType: RecurrenceType;
  selectedWeekdaysJson: string | null;
  onceDate: string | null;
  requiresApproval: number;
};

function tasksSection(today: string): PointsRuleSection | null {
  // Active templates: not deleted, and a one-off task only until its day.
  const templates = db.prepare(`
    SELECT title, points, assignmentMode, recurrenceType, selectedWeekdaysJson, onceDate, requiresApproval
    FROM task_templates
    WHERE deletedAt IS NULL AND (recurrenceType <> 'once' OR onceDate >= ?)
    ORDER BY points DESC, title ASC
  `).all(today) as TemplateRow[];
  if (templates.length === 0) return null;
  const lines = templates.map((template) => {
    const approval = template.requiresApproval ? ', vanem kinnitab' : '';
    return `${template.title}: +${stars(template.points)} (${who(template.assignmentMode)}, ${when(template)}${approval})`;
  });
  lines.push(`Kui mõlemad lapsed teevad kõik päeva tegevused ära: mõlemale +${stars(1)} boonust.`);
  return { id: 'tegevused', title: '✅ Päevategevused', lines };
}

function monthSection(): PointsRuleSection {
  const prize = getMonthlyPrizeStars();
  const lines = ['Päeva karika saab see, kes tegi sel päeval rohkem harjutusi.'];
  if (prize > 0) lines.push(`Kuu lõpus saab kõige rohkem karikaid kogunu +${stars(prize)}, kui harjutas üle poole kuu päevadest.`);
  return { id: 'kuu', title: '🏆 Karikad ja kuu võitja', lines };
}

// The sibling team goal: what both have to do this week and what it pays.
function teamGoalSection(): PointsRuleSection | null {
  const goal = getTeamGoalSettings();
  if (!goal.enabled) return null;
  const each = goal.minEach > 0 ? `, kumbki vähemalt ${goal.minEach}` : '';
  const lines = [`Kui Kiur ja Kirsi teevad nädalas (E–P) koos ${goal.target} harjutust${each}: mõlemale +${stars(goal.rewardStars)}.`];
  if (goal.holidayDouble && goal.rewardStars > 0) lines.push(`Koolivaheaja nädalal on auhind topelt: mõlemale +${stars(goal.rewardStars * 2)}.`);
  return { id: 'koos', title: '🤝 Ühine eesmärk', lines };
}

// The open Kaardimäng competition's prizes; without one, how it works.
function kaardimangSection(today: string): PointsRuleSection {
  const competition = activeCompetition(today);
  if (!competition) {
    return { id: 'kaardimang', title: '🗺️ Kaardimäng', lines: ['Kui vanem avab kaardimängu võistluse, saavad lapsed esikolmikusse jõudmise eest tähti.'] };
  }
  const [first, second, third] = competition.rewards;
  return {
    id: 'kaardimang',
    title: '🗺️ Kaardimäng',
    lines: [
      `Võistlus „${competition.title}“: 1. koht +${stars(first)}, 2. koht +${stars(second)}, 3. koht +${stars(third)} (lastele, kui võistlus lõpeb).`,
      'Punkte annavad päeva kolm esimest vooru võistluse kaartidel; vanemad saavad medali.'
    ]
  };
}

// Korrutusmäng adds prizes on top of the normal exercise stars. Shown only
// while the parent has the game on for a child.
function korrutusmangSection(): PointsRuleSection | null {
  if (!hasActiveLearningExercise('kiur', KORRUTUSMANG_EXERCISE_ID) && !hasActiveLearningExercise('kirsi', KORRUTUSMANG_EXERCISE_ID)) return null;
  const settings = korrutusmangSettings();
  const lines = ['Korrutusmängu voorud annavad tähti nagu teised harjutused.'];
  if (settings.bossPrizeStars > 0) lines.push(`Valvuri esmakordne alistamine: +${stars(settings.bossPrizeStars)}.`);
  if (settings.weeklyPrizeStars > 0) lines.push(`Nädala võitja (vähemalt 3 mängupäeva): +${stars(settings.weeklyPrizeStars)}.`);
  if (settings.familyGoalStars > 0) lines.push(`Kui pere kogub nädalas ${settings.familyGoalCrowns} krooni: mõlemale +${stars(settings.familyGoalStars)}.`);
  return { id: 'korrutusmang', title: '👑 Korrutusmäng', lines };
}

export function pointsRules(today = todayDateString()): PointsRuleSection[] {
  return [
    learningSection(),
    streakSection(),
    tasksSection(today),
    monthSection(),
    teamGoalSection(),
    kaardimangSection(today),
    korrutusmangSection(),
    { id: 'vanem', title: '🎁 Vanemalt', lines: ['Vanem võib tähti ka kinkida või parandada.'] }
  ].filter((section): section is PointsRuleSection => section !== null);
}
