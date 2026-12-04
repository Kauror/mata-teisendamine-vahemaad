// The answer normalisers, in one place (audit 4.12 P3). They deliberately do
// not all agree — each variant below says what it forgives and why — but the
// shared building blocks are defined once, so a fix to one is a fix to all.
// Changing what a variant returns changes which answers count as right (or
// which stored keys match), so every variant is pinned against its former
// copy in answerNormalize.test.ts.

// Invisible characters (soft hyphen, zero-width space/joiners, word joiner,
// byte-order mark): never part of an answer or a word, on either side.
export const INVISIBLE_CHARACTERS = new RegExp(`[${[0x00ad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff].map((code) => String.fromCharCode(code)).join('')}]`, 'gu');

// The typographic variants of an apostrophe a phone keyboard types (iOS turns
// ' into ’ on its own).
export const APOSTROPHE_VARIANTS = /[‘’‛ʼʹ´`′]/g;

const TRAILING_SENTENCE_PUNCTUATION = /[.!?…]+$/u;

export function stripInvisible(value: string) {
  return value.replace(INVISIBLE_CHARACTERS, '');
}

// Case, surrounding and repeated whitespace only, after Unicode normalisation.
// NFKC also folds compatibility forms (full-width digits, ligatures): the
// server's score check and the sprint board use it; NFC keeps them distinct.
export function plainTextKey(value: unknown, form: 'NFC' | 'NFKC', locale: 'et' | 'en') {
  return String(value ?? '').normalize(form).trim().replace(/\s+/g, ' ').toLocaleLowerCase(locale);
}

// A typed English answer (words test, kontrolltöö): forgives case, spacing,
// invisible characters, the apostrophe variant and a sentence's closing
// punctuation ("Good morning!" = "good morning"). The kontrolltöö also reads
// commas as spaces and curly double quotes as straight ones.
export function normalizeEnglishAnswer(value: string, options: { commasAndQuotes?: boolean } = {}): string {
  let text = value
    .normalize('NFC')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(APOSTROPHE_VARIANTS, "'");
  if (options.commasAndQuotes) text = text.replace(/[“”„]/g, '"').replace(/,/g, ' ');
  return text
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(TRAILING_SENTENCE_PUNCTUATION, '')
    .trim()
    .toLocaleLowerCase('en');
}

// Whole words only, so a longer word that merely starts the same way
// ("literature") is never touched.
const US_TO_UK: Readonly<Record<string, string>> = {
  color: 'colour', colors: 'colours', colorful: 'colourful', colored: 'coloured',
  favorite: 'favourite', favorites: 'favourites',
  gray: 'grey',
  center: 'centre', centers: 'centres',
  theater: 'theatre', theaters: 'theatres',
  neighbor: 'neighbour', neighbors: 'neighbours',
  meter: 'metre', meters: 'metres',
  kilometer: 'kilometre', kilometers: 'kilometres',
  centimeter: 'centimetre', centimeters: 'centimetres',
  millimeter: 'millimetre', millimeters: 'millimetres',
  liter: 'litre', liters: 'litres',
  harbor: 'harbour', flavor: 'flavour', humor: 'humour', honor: 'honour', behavior: 'behaviour',
  pajamas: 'pyjamas', jewelry: 'jewellery', cozy: 'cosy',
  airplane: 'aeroplane', airplanes: 'aeroplanes',
  traveling: 'travelling', traveled: 'travelled', traveler: 'traveller', travelers: 'travellers',
  catalog: 'catalogue',
  mom: 'mum', moms: 'mums',
  math: 'maths'
};

// Two spellings of the same English word: a hyphen and a space
// ("ice-cream" = "ice cream") and the US and UK spelling ("color" =
// "colour"). Applied to an already normalised answer; it only ever adds
// accepted answers, never takes one away.
export function englishSpellingKey(normalized: string): string {
  return normalized
    .replace(/\s*-\s*/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => US_TO_UK[word] ?? word)
    .join(' ');
}

// Kordamine's typed answer: case and spacing after NFC, and a decimal comma
// read as a point (the first one only, as it always was). Estonian õäöü are
// kept: "pöid" is not "poid" (audit 4.12 #7).
export function normalizeRemediationAnswer(value: unknown) {
  return plainTextKey(value, 'NFC', 'et').replace(',', '.');
}

// Kordamine's mistake identity: case, spacing and diacritics folded, so the
// same task captured twice is one mistake. Stored keys depend on it: never
// change it.
export function foldedMistakeKey(value: unknown) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
}
