import {expect, test} from 'vitest';

import {AMBIGUOUS_NAMES, cn} from '@/utils/cn';

import {blocks, designBlocks} from '../utils/theme-css';

const namesOf = (kind: string) => [
  ...new Set(
    [blocks.theme, designBlocks.values]
      .flatMap((values) => [...values.keys()])
      .filter((name) => name.startsWith(`--${kind}-`) && !name.slice(2).includes('--'))
      .map((name) => name.slice(kind.length + 3)),
  ),
];

test.each(Object.entries(AMBIGUOUS_NAMES))(
  'every %s name of the stylesheet is listed, and no other',
  (kind, listed) => {
    expect([...listed].sort()).toEqual(namesOf(kind).sort());
  },
);

const REPLACES: Record<string, (name: string) => [earlier: string, later: string]> = {
  text: (name) => ['text-sm', `text-${name}`],
  shadow: (name) => ['shadow-md', `shadow-${name}`],
  'font-weight': (name) => ['font-bold', `font-${name}`],
  spacing: (name) => ['h-9 w-9', `size-${name}`],
  radius: (name) => ['rounded-md', `rounded-${name}`],
  ease: (name) => ['ease-in', `ease-${name}`],
  animate: (name) => ['animate-spin', `animate-${name}`],
  blur: (name) => ['blur-sm', `blur-${name}`],
};

test.each(Object.entries(REPLACES))(
  'a named %s value replaces an earlier class, and a later class replaces it',
  (kind, replaces) => {
    const names = namesOf(kind).filter((name) => !name.includes('*'));
    const kept = names.flatMap((name) => {
      const [earlier, later] = replaces(name);
      const plain = kind === 'spacing' ? 'size-9' : earlier;
      return [
        cn(earlier, later) === later ? [] : [`${earlier} ${later}`],
        cn(later, plain) === plain ? [] : [`${later} ${plain}`],
      ].flat();
    });
    expect(names.length).toBeGreaterThan(0);
    expect(kept).toEqual([]);
  },
);

test('a text colour and a text size stand together', () => {
  expect(cn('text-chip', 'text-ink-soft')).toBe('text-chip text-ink-soft');
});
