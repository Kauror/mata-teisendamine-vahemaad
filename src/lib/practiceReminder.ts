import { CHILD_PROFILES } from '@/lib/profiles';
import type { ChildLearner } from '@/lib/auth/deviceBinding';
import { schoolHolidayOn } from '@/lib/schoolHoliday';

// The 5 PM nudge a child's own phone gets when they have done nothing in
// Harjutaja today. Ten messages that go round in turn, each child starting at a
// different place so the two phones do not say the same thing on the same day.

const MESSAGES: Array<(name: string) => { title: string; body: string }> = [
  (name) => ({ title: `Hei, ${name}! 👋`, body: 'Harjutaja igatseb sind. Üks väike harjutus ja täht on sinu! ⭐' }),
  (name) => ({ title: 'Ajurakud ootavad trenni 🧠', body: `${name}, teeme 5 minutit harjutamist? Sinu aju tänab!` }),
  (name) => ({ title: 'Tähejaht on alanud! ⭐', body: `${name}, täna pole veel ühtegi tähte korjatud. Lähme püüdma!` }),
  (name) => ({ title: 'Ära lase seerial kustuda 🔥', body: `${name}, üks harjutus hoiab sinu tule põlemas.` }),
  (name) => ({ title: 'Salajane missioon 🕵️', body: `Agent ${name}: sinu tänane ülesanne on teha üks harjutus. Kas võtad vastu?` }),
  (name) => ({ title: 'Kleepsud ootavad 🎨', body: `${name}, tähtedega saab kleepse osta. Teeme ühe harjutuse?` }),
  (name) => ({ title: 'Kell on harjutamise aeg ⏰', body: `${name}, sinu harjutused igatsevad sind juba. Hüppa korraks sisse!` }),
  (name) => ({ title: 'Superkangelase treening 🦸', body: `Iga kangelane harjutab iga päev. Sinu kord, ${name}!` }),
  (name) => ({ title: 'Üks kiire mäng? 🎮', body: `${name}, Korrutusmäng, Nuputamine või lugemine — vali ise, mis täna tuleb!` }),
  (name) => ({ title: 'Täna on veel aega! 🌟', body: `${name}, natuke harjutamist ja päev on võidetud. Sa saad hakkama!` })
];

export const PRACTICE_REMINDER_COUNT = MESSAGES.length;

// Holiday mode (19.12): during a school break the nudge is lighter, says it is
// a holiday and points at the team goal, which pays double in a holiday week.
const HOLIDAY_MESSAGES: Array<(name: string, holiday: string) => { title: string; body: string }> = [
  (name, holiday) => ({ title: `${holiday} on käes! 🎉`, body: `${name}, puhka hästi! Üks väike harjutus ja täht on ikka sinu. ⭐` }),
  (name) => ({ title: 'Vaheaja väljakutse 🤝', body: `${name}, kas ühine eesmärk on sel nädalal juba täis? Aita kaasa!` }),
  (name) => ({ title: 'Puhkus, aga aju ootab mängu 🧠', body: `${name}, 5 minutit Nuputamist või Korrutusmängu?` }),
  (name) => ({ title: 'Mõnus vaheaja päev? ❄️', body: `${name}, tee üks harjutus ja siis jälle puhkama!` }),
  (name) => ({ title: 'Kleepsud ootavad 🎨', body: `${name}, vaheajal on aega album täis korjata. Teeme ühe harjutuse?` })
];

const OFFSET: Record<ChildLearner, number> = { kiur: 0, kirsi: 5 };
const HOLIDAY_OFFSET: Record<ChildLearner, number> = { kiur: 0, kirsi: 2 };

function dayNumber(date: string) {
  return Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
}

export function practiceReminder(learner: ChildLearner, date: string) {
  const holiday = schoolHolidayOn(date);
  if (holiday) {
    const index = ((dayNumber(date) + HOLIDAY_OFFSET[learner]) % HOLIDAY_MESSAGES.length + HOLIDAY_MESSAGES.length) % HOLIDAY_MESSAGES.length;
    const text = HOLIDAY_MESSAGES[index](CHILD_PROFILES[learner].name, holiday.name);
    return { ...text, url: `/${learner}`, tag: `practice-reminder-${learner}`, index, holiday: true };
  }
  const index = ((dayNumber(date) + OFFSET[learner]) % MESSAGES.length + MESSAGES.length) % MESSAGES.length;
  const text = MESSAGES[index](CHILD_PROFILES[learner].name);
  return { ...text, url: `/${learner}`, tag: `practice-reminder-${learner}`, index, holiday: false };
}

// The reminder time, "HH:MM" in Tallinn. PRACTICE_REMINDER_TIME=off switches it off.
export const DEFAULT_REMINDER_TIME = '17:00';
// A reminder the server could not send by then (it was down) is skipped, not sent late.
export const REMINDER_LATEST_MINUTES = 3 * 60;

export function parseReminderTime(value: string | undefined): number | null {
  const raw = (value ?? DEFAULT_REMINDER_TIME).trim().toLowerCase();
  if (raw === 'off') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return parseReminderTime(DEFAULT_REMINDER_TIME);
  return Number(match[1]) * 60 + Number(match[2]);
}

// Whether now (minutes after Tallinn midnight) is inside the sending window.
export function reminderDue(minutesNow: number, reminderAt: number) {
  return minutesNow >= reminderAt && minutesNow < reminderAt + REMINDER_LATEST_MINUTES;
}
