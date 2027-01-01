import {writeFileSync} from 'node:fs';

const BANKS_PER_COUNTRY = {
  AT: 420,
  BE: 32,
  BG: 22,
  CY: 14,
  CZ: 28,
  DE: 1240,
  DK: 62,
  EE: 14,
  ES: 78,
  FI: 34,
  FR: 118,
  GR: 16,
  HR: 24,
  HU: 26,
  IE: 18,
  IS: 8,
  IT: 318,
  LI: 6,
  LT: 22,
  LU: 18,
  LV: 14,
  MT: 10,
  NL: 30,
  NO: 92,
  PL: 44,
  PT: 32,
  RO: 24,
  SE: 66,
  SI: 14,
  SK: 16,
};
const FIRST = [
  'Example',
  'Sample',
  'Mock',
  'Demo',
  'Dummy',
  'Pretend',
  'Makebelieve',
  'Fable',
  'Muster',
  'Placeholder',
];
const LAST = [
  'ville',
  'stad',
  'burg',
  'haven',
  'vik',
  'berg',
  'dorf',
  'by',
  'grad',
  'ora',
  'ia',
  'mouth',
  'field',
];
const KINDS = ['Bank', 'Savings Bank', 'Community Bank', 'Credit Union', 'Mutual', 'Direct'];
const GROUPS: Record<string, string[]> = {
  AT: ['Raiffeisenbank', 'Raiffeisenbank', 'Volksbank', 'Sparkasse'],
  DE: ['Sparkasse', 'Volksbank', 'Raiffeisenbank', 'VR Bank', 'Kreissparkasse', 'Sparda-Bank'],
};
const SIDES = ['', ' North', ' South', ' East', ' West', ' am See', ' Old Town', ' Harbour'];

const places = SIDES.flatMap((side) =>
  LAST.flatMap((last) => FIRST.map((first) => `${first}${last}${side}`)),
);

function banksOf(country: string, count: number, shift: number) {
  const kinds = GROUPS[country] ?? KINDS;
  return Array.from({length: count}, (_, index) => {
    const kind = kinds[(index + Math.floor(index / places.length)) % kinds.length]!;
    const place = places[(index + shift * 7) % places.length]!;
    return GROUPS[country] ? `${kind} ${place}` : `${place} ${kind}`;
  }).toSorted();
}

const list = Object.fromEntries(
  Object.entries(BANKS_PER_COUNTRY).map(([country, count], shift) => [
    country,
    banksOf(country, count, shift),
  ]),
);
writeFileSync(
  `${import.meta.dirname}/../src/banks/sync-list.json`,
  `${JSON.stringify({logos: null, banks: list}, null, 2)}\n`,
);
