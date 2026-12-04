import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reviewContext } from '@/lib/reviewAnswers';
import { SavedQuestionReview, type SavedReviewQuestion } from './AnswerReview';
import { LegacyServerQuestion } from './answerReview.legacyFixture';

type Row = { learner: string; subject: string; topic: string; category: string };
type Case = { name: string; row: Row; q: SavedReviewQuestion & { question: string } };

const kiurMath: Row = { learner: 'kiur', subject: 'matemaatika', topic: 'pikkus', category: 'Pikkusühikud' };
const kirsiMath: Row = { learner: 'kirsi', subject: 'matemaatika', topic: 'loendamine', category: 'Kirsi loendamine' };
const kiurClock: Row = { learner: 'kiur', subject: 'matemaatika', topic: 'kell', category: 'Kell' };
const kiurReading: Row = { learner: 'kiur', subject: 'lugemine', topic: 'lugemine', category: 'Lugemine' };
const kirsiReading: Row = { learner: 'kirsi', subject: 'lugemine', topic: 'pilt-ja-sona', category: 'Lugemine' };
const english: Row = { learner: 'kiur', subject: 'inglise-keel', topic: 'sprint', category: 'Inglise keel' };
const kordamine: Row = { learner: 'kiur', subject: 'kordamine', topic: 'kordamine', category: 'Kordamine' };

const cases: Case[] = [
  { name: 'numeric with a unit', row: kiurMath, q: { id: 'a', question: '3 m = ? cm', userAnswer: '30', correctAnswer: 300, expectedUnit: 'cm', isCorrect: false, kind: 'numeric', explanation: '1 m = 100 cm' } },
  { name: 'ordering', row: kiurMath, q: { id: 'b', question: 'Järjesta', userAnswer: 'A → B', isCorrect: true, kind: 'ordering', orderingDirection: 'asc', orderingCards: [{ id: '1', label: 'A', valueMm: 1 }, { id: '2', label: 'B', valueMm: 2 }] } },
  { name: 'comparison sign', row: kiurMath, q: { id: 'c', question: '3 ? 4', userAnswer: '>', correctAnswer: -1, isCorrect: false, kind: 'choice' } },
  { name: 'counting objects', row: kirsiMath, q: { id: 'd', question: 'Mitu õuna?', userAnswer: '4', correctAnswer: 4, isCorrect: true, type: 'counting', emoji: '🍎', count: 4, objectLabel: 'õuna' } },
  { name: 'clock', row: kiurClock, q: { id: 'e', question: 'Mis kell on?', userAnswer: '3:15', correctAnswerText: '3:30', isCorrect: false, kind: 'text', clockHour: 3, clockMinutes: 30 } },
  { name: 'reading text with source and evidence', row: kiurReading, q: { id: 'f', question: 'Kes tuli?', userAnswer: 'Kass', correctAnswerText: 'Koer', isCorrect: false, text: 'Koer tuli koju.', sourceAuthor: 'Autor', sourceTitle: 'Lugu', evidenceText: 'Koer tuli' } },
  { name: 'Kirsi picture and word', row: kirsiReading, q: { id: 'g', question: '🐶 — koer', userAnswer: 'kass', selectedWord: 'kass', correctWord: 'koer', correctAnswer: 0, isCorrect: false, kind: 'choice', image: '🐶' } },
  { name: 'English pair', row: english, q: { id: 'h', question: 'cat — kass', userAnswer: 'Jah', estonian: 'kass', isCorrect: true } },
  { name: 'Kordamine reading text', row: kordamine, q: { id: 'i', question: 'Kes tuli?', userAnswer: 'Koer', correctAnswerText: 'Koer', isCorrect: true, text: 'Koer tuli koju.' } },
  { name: 'empty answer', row: kiurMath, q: { id: 'j', question: '2 + 2', userAnswer: '', selectedAnswer: '4', correctAnswer: 4, isCorrect: false } }
];

function shared(q: SavedReviewQuestion, row: Row, answerFallbacks?: boolean) {
  return renderToStaticMarkup(createElement(SavedQuestionReview, { question: q, index: 2, ctx: reviewContext(row), answerFallbacks }));
}

describe('one answer review for every result screen (audit 4.12 #17)', () => {
  it.each(cases)('the server history page draws "$name" exactly as before', ({ q, row }) => {
    const before = renderToStaticMarkup(createElement(LegacyServerQuestion, { q, i: 2, row }));
    expect(shared(q, row, false)).toBe(before);
  });

  it('the offline screens draw the clock, the counted objects and the reading text', () => {
    const byName = Object.fromEntries(cases.map((item) => [item.name, item]));
    expect(shared(byName.clock.q, byName.clock.row)).toContain('clock-question-visual');
    expect(shared(byName['counting objects'].q, byName['counting objects'].row)).toContain('counting-object-grid');
    const reading = shared(byName['reading text with source and evidence'].q, byName['reading text with source and evidence'].row);
    expect(reading).toContain('Koer tuli koju.');
    expect(reading).toContain('Allikas: Autor, &quot;Lugu&quot;');
    expect(reading).toContain('Tekstis oli kirjas:');
    expect(shared(byName['Kirsi picture and word'].q, byName['Kirsi picture and word'].row)).toContain('🐶 ↔ koer');
  });

  it('the offline screens still fall back to the selected answer', () => {
    const empty = cases.find((item) => item.name === 'empty answer')!;
    expect(shared(empty.q, empty.row)).toContain('<span>Sinu vastus:</span> <strong>4 </strong>');
  });

  it('no page keeps its own copy of the review card markup', () => {
    const appDir = path.resolve(__dirname, '..');
    const copies: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (full.endsWith('.tsx') && !full.endsWith('AnswerReview.tsx') && !full.endsWith('.legacyFixture.tsx')
          && readFileSync(full, 'utf8').includes('result-review-card')) copies.push(path.relative(appDir, full));
      }
    };
    walk(appDir);
    expect(copies).toEqual([]);
  });
});
