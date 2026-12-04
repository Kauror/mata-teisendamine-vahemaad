import { describe, expect, it } from 'vitest';
import { loodusopetusOpikCourse } from '@/content/textbook/loodusopetus-opik';
import type { Question } from '@/lib/textbook/types';

// Proofreading guards for the Loodusõpetus textbook units (review 2026-11-20):
// typos the child saw, keys given away by the form of the options, and a few
// questions whose key was wrong or ambiguous.

const units = loodusopetusOpikCourse.units.filter((unit) => unit.status === 'ready');
const questions = units.flatMap((unit) => unit.questions);
const byId = new Map(questions.map((question) => [question.id, question]));

function textsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => textsOf(item, out));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'id' || key.endsWith('Id') || key.endsWith('Ids') || key === 'url' || key === 'src') continue;
      textsOf(item, out);
    }
  }
  return out;
}

function choice(id: string) {
  const question = byId.get(id);
  if (!question || question.answer.type !== 'single_choice') throw new Error(`${id} is not a single-choice question`);
  return question.answer;
}

const firstWord = (text: string) => text.trim().split(/\s+/)[0].toLocaleLowerCase('et').replace(/[,.!?]+$/, '');

describe('textbook proofreading', () => {
  it('shows the child no broken diacritics or tripled letters', () => {
    const odd = /([õäöü])(?!\1)[õäöü]|([a-zõäöü])\2\2/iu;
    const offenders = units.flatMap((unit) => textsOf(unit).filter((text) => odd.test(text) && !/tööülesan/iu.test(text)));
    expect(offenders).toEqual([]);
  });

  it('has none of the Unit 17 typos left', () => {
    const all = textsOf(units).join('\n');
    for (const typo of ['Jäärjesta', 'jõüab', 'ölda', 'mööõda', 'tänavaaadress', 'pangavarenguid', 'maanteetee']) {
      expect(all).not.toContain(typo);
    }
  });

  it('never gives the key away by being the only option with a different first word', () => {
    const leaks = questions.filter((question) => {
      if (question.answer.type !== 'single_choice') return false;
      const { options, correctOptionId } = question.answer;
      const key = options.find((option) => option.id === correctOptionId)!;
      const others = options.filter((option) => option.id !== correctOptionId).map((option) => firstWord(option.text));
      return others.length >= 2 && new Set(others).size === 1 && firstWord(key.text) !== others[0];
    });
    expect(leaks.map((question: Question) => question.id)).toEqual([]);
  });

  it('answers Unit 22 «Miks» questions in one form: every option starts with «Sest»', () => {
    const unit22 = units.find((unit) => unit.number === 22)!;
    const why = unit22.questions.filter((question) => question.stem.startsWith('Miks') && question.answer.type === 'single_choice');
    const mixed = why.filter((question) => {
      if (question.answer.type !== 'single_choice') return false;
      const starts = new Set(question.answer.options.map((option) => firstWord(option.text) === 'sest'));
      return starts.size > 1;
    });
    expect(mixed.map((question) => question.id)).toEqual([]);
  });

  it('has a single correct pair in Unit 13 q044 (1 cm – 3 km is not 1 : 300 000 any more)', () => {
    const question = byId.get('lo-opik-u13-q044');
    expect(question?.answer.type).toBe('multiple_selection');
    const texts = textsOf(question?.answer);
    expect(texts).toContain('1 cm – 3 km');
    expect(texts).not.toContain('1 : 300 000');
  });

  it('does not claim that a borehole reaches below the crust (Unit 19 q016)', () => {
    const texts = textsOf(byId.get('lo-opik-u19-q016')?.answer);
    expect(texts.join(' ')).not.toMatch(/maakoore alt/u);
  });

  it('orders the Osmussaare earthquake by cause and effect only (Unit 21 q063)', () => {
    const question = byId.get('lo-opik-u21-q063');
    if (question?.answer.type !== 'ordering') throw new Error('q063 is not an ordering');
    const ordered = question.answer.correctOrder.map((id) => question.answer.type === 'ordering' && question.answer.items.find((item) => item.id === id)?.text);
    expect(ordered[0]).toMatch(/pinge/u);
    expect(ordered[1]).toMatch(/nihe/u);
    expect(ordered[3]).toMatch(/Tallinna/u);
    expect(textsOf(question.answer).join(' ')).not.toMatch(/kahjustusi/u);
  });

  it('keeps the Unit 17 border question grammatical', () => {
    const answer = choice('lo-opik-u17-q071');
    const key = answer.options.find((option) => option.id === answer.correctOptionId)!;
    expect(key.text).toBe('Sest joon näitab, kus lõpeb ühe riigi ala ja algab teise oma.');
  });

  it('bumped the content version of every corrected unit', () => {
    // Audit 2026-12-04 #8 rebalanced Units 10, 19, 20 and 21 again.
    const rebalanced = new Set([10, 19, 20, 21]);
    for (const unit of units) expect(unit.contentVersion, `Unit ${unit.number}`).toBe(rebalanced.has(unit.number) ? '2026-12-04.1' : '2026-11-20.1');
  });
});

// Audit 2026-12-04 #8: always tapping «Vale» scored about 87 % in Units 19-21
// (33 of 38 true/false keys were «Vale»), and «pick the longest option» was
// right in 56-62 % of the single-choice questions of Units 10, 20 and 21.
describe('answer keys are not given away by their form', () => {
  const isTrueFalse = (question: Question) => question.answer.type === 'single_choice' && question.answer.options.length === 2 &&
    question.answer.options.some((option) => option.text === 'Õige') && question.answer.options.some((option) => option.text === 'Vale');
  const keyedVale = (question: Question) => {
    const answer = question.answer;
    return answer.type === 'single_choice' && answer.options.find((option) => option.id === answer.correctOptionId)?.text === 'Vale';
  };

  it.each([10, 19, 20, 21])('Unit %i keys about half of its true/false statements «Õige»', (number) => {
    const unit = units.find((candidate) => candidate.number === number)!;
    const trueFalse = unit.questions.filter(isTrueFalse);
    const vale = trueFalse.filter(keyedVale);
    expect(trueFalse.length).toBeGreaterThan(0);
    expect(vale.length / trueFalse.length).toBeLessThanOrEqual(0.6);
    expect(vale.length / trueFalse.length).toBeGreaterThanOrEqual(1 / 3);
  });

  it('across Units 19-21 always tapping «Vale» scores at most 60 %', () => {
    const trueFalse = units.filter((unit) => unit.number >= 19 && unit.number <= 21).flatMap((unit) => unit.questions).filter(isTrueFalse);
    const vale = trueFalse.filter(keyedVale);
    expect(vale.length / trueFalse.length).toBeLessThanOrEqual(0.6);
  });

  it.each([10, 20, 21])('Unit %i: the right option is the single longest one in at most a third of its questions', (number) => {
    const unit = units.find((candidate) => candidate.number === number)!;
    let choices = 0;
    let longest = 0;
    for (const question of unit.questions) {
      if (question.answer.type !== 'single_choice' || isTrueFalse(question)) continue;
      const answer = question.answer;
      const lengths = answer.options.map((option) => option.text.length);
      const max = Math.max(...lengths);
      const key = answer.options.find((option) => option.id === answer.correctOptionId)!.text.length;
      choices += 1;
      if (key === max && lengths.filter((length) => length === max).length === 1) longest += 1;
    }
    expect(longest / choices).toBeLessThanOrEqual(1 / 3);
  });
});
