import { describe, expect, it } from 'vitest';
import {
  englishSpellingKey,
  foldedMistakeKey,
  normalizeEnglishAnswer,
  normalizeRemediationAnswer,
  plainTextKey,
  stripInvisible
} from '@/lib/shared/answerNormalize';
import { isAnswerCorrect, normalizeAnswer } from '@/lib/vocabulary/answers';
import { normalizeSlotAnswer } from '@/lib/unitTests/grading';
import { stripInvisible as importStripInvisible, wordKey } from '@/lib/vocabulary/importPlan';
import { remediationAnswerMatches } from '@/lib/shared/remediationAnswer';
import { sprintKeys } from '@/lib/englishGame';

// The copies each checker had before the normalisers were merged (audit 4.12
// P3), kept verbatim as the reference: every variant must return exactly what
// its old copy did, so no child's answer changes verdict.
const INVISIBLE = new RegExp(`[${[0x00ad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff].map((code) => String.fromCharCode(code)).join('')}]`, 'gu');
const APOSTROPHES = /[‘’‛ʼʹ´`′]/g;
const legacy = {
  vocab: (value: string) => value.normalize('NFC').replace(INVISIBLE, '').replace(APOSTROPHES, "'").replace(/\s+/gu, ' ').trim().replace(/[.!?…]+$/u, '').trim().toLocaleLowerCase('en'),
  slot: (value: string) => value.normalize('NFC').replace(INVISIBLE, '').replace(APOSTROPHES, "'").replace(/[“”„]/g, '"').replace(/,/g, ' ').replace(/\s+/gu, ' ').trim().replace(/[.!?…]+$/u, '').trim().toLocaleLowerCase('en'),
  vocabKey: (value: string) => legacy.vocab(value).replace(/\s*-\s*/gu, ' ').replace(/\s+/gu, ' ').trim(),
  remediationAnswer: (value: unknown) => String(value ?? '').normalize('NFC').trim().toLocaleLowerCase('et').replace(/\s+/g, ' ').replace(',', '.'),
  remediationKey: (value: unknown) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '),
  optionKey: (value: unknown) => String(value ?? '').normalize('NFC').trim().toLocaleLowerCase('et').replace(/\s+/g, ' '),
  scoreVerifier: (value: unknown) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('et'),
  sprint: (value: string, locale: 'et' | 'en') => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase(locale),
  strip: (value: string) => value.replace(INVISIBLE, '')
};

const SOFT_HYPHEN = String.fromCharCode(0x00ad);
const ZERO_WIDTH = String.fromCharCode(0x200b);
const BOM = String.fromCharCode(0xfeff);
const CORPUS = [
  '', ' ', '  Good   morning!  ', 'GOOD MORNING', "I'm late.", 'I’m late', 'Iʼm late…', 'don`t', 'it´s', 'it′s',
  'ice-cream', 'ice - cream', 'ice cream', 'Ice-Cream!', 'color', 'Colour', 'favorite colors', 'gray', 'math', 'mum',
  `wa${SOFT_HYPHEN}ter`, `${ZERO_WIDTH}cat${BOM}`, 'cat\t\ndog', '“Hello”, she said.', '„Tere“', 'one, two, three',
  'Pöid', 'PÖÖRE', 'õun', 'Õun', 'äär', 'üks', 'SÜDA', 'š', 'ž', 'é', 'é', 'Å', 'Å',
  '１２３', 'ﬁsh', 'Ⅻ', '3,5', '3,5,7', ' 3 , 5 ', '−5', 'Straße', 'İstanbul', 'ΣΊΣΥΦΟΣ', '?!', '...', 'Yes, they are.',
  "No, they aren't.", 'Are you Estonian?', 'I go to school', 'look (at)', 'eat / have breakfast', 'girl; girls'
];

describe('answer normalisers', () => {
  it('each variant returns exactly what its former copy returned', () => {
    for (const value of CORPUS) {
      expect(normalizeEnglishAnswer(value), value).toBe(legacy.vocab(value));
      expect(normalizeAnswer(value), value).toBe(legacy.vocab(value));
      expect(normalizeEnglishAnswer(value, { commasAndQuotes: true }), value).toBe(legacy.slot(value));
      expect(normalizeSlotAnswer(value), value).toBe(legacy.slot(value));
      if (!/colou?r|favou?rite|gray|math/iu.test(value)) expect(englishSpellingKey(normalizeEnglishAnswer(value)), value).toBe(legacy.vocabKey(value));
      expect(normalizeRemediationAnswer(value), value).toBe(legacy.remediationAnswer(value));
      expect(foldedMistakeKey(value), value).toBe(legacy.remediationKey(value));
      expect(plainTextKey(value, 'NFC', 'et'), value).toBe(legacy.optionKey(value));
      expect(plainTextKey(value, 'NFKC', 'et'), value).toBe(legacy.scoreVerifier(value));
      expect(plainTextKey(value, 'NFKC', 'en'), value).toBe(legacy.sprint(value, 'en'));
      expect(sprintKeys(value, 'et')[0] ?? '', value).toBe(legacy.sprint(value, 'et'));
      expect(stripInvisible(value), value).toBe(legacy.strip(value));
      expect(importStripInvisible(value), value).toBe(legacy.strip(value));
    }
    for (const value of [null, undefined, 12, 3.5]) {
      expect(normalizeRemediationAnswer(value)).toBe(legacy.remediationAnswer(value));
      expect(foldedMistakeKey(value)).toBe(legacy.remediationKey(value));
      expect(plainTextKey(value, 'NFKC', 'et')).toBe(legacy.scoreVerifier(value));
    }
  });

  it('keeps the deliberate differences', () => {
    // Kordamine keeps õäöü (audit 4.12 #7); only the mistake identity folds them.
    expect(remediationAnswerMatches('poid', 'pöid')).toBe(false);
    expect(foldedMistakeKey('Pöid')).toBe(foldedMistakeKey('poid'));
    // NFKC folds full-width digits for the score check; NFC does not.
    expect(plainTextKey('１２', 'NFKC', 'et')).toBe('12');
    expect(plainTextKey('１２', 'NFC', 'et')).toBe('１２');
    // The kontrolltöö reads a comma as a space; the words test does not.
    expect(normalizeSlotAnswer('Yes, they are.')).toBe('yes they are');
    expect(normalizeAnswer('Yes, they are.')).toBe('yes, they are');
    // The words test's spelling rules.
    expect(englishSpellingKey(normalizeAnswer('Ice-Cream'))).toBe('ice cream');
    expect(englishSpellingKey(normalizeAnswer('favorite colors'))).toBe('favourite colours');
    expect(isAnswerCorrect({ english: 'favourite colour', acceptedAnswers: [] }, 'favorite color')).toBe(true);
  });

  it('keeps the vocabulary import key', () => {
    expect(wordKey(` ${SOFT_HYPHEN}Õun `, 'Apple')).toBe('õun␟apple');
  });
});
