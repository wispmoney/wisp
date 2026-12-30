import {expect, test} from 'vitest';

import {type BarPart, type BarSeries, barShade} from '@/components/charts/period-bar';

import {
  type Context,
  css,
  designBlocks,
  designColour,
  designLookup,
  mixed,
  utilityRule,
} from '../utils/theme-css';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};
const TEXT = 4.5;
const GRAPHIC = 3;
const namesOf = (group: string) =>
  [...designBlocks.values.keys()].flatMap((name) => name.split(`--color-${group}-`)[1] ?? []);
const CATEGORIES = namesOf('category');
const TAGS = namesOf('tag');

const CONTEXTS: Context[] = (['light', 'dark'] as const).flatMap((theme) => [
  {theme, wide: false},
  {theme, wide: true},
]);
const contextName = ({theme, wide}: Context) => `${theme} theme, ${wide ? 'desktop' : 'phone'}`;
const GROUNDS = [
  'paper',
  'surface',
  'tint',
  'row-hover',
  'row-selected',
  'row-selected-hover',
  'row-selected-press',
];

type Pair = {fg: string; on: string[]; min: 4.5 | 3; job: string};
const designPairs: Pair[] = [
  {fg: 'ink', on: GROUNDS, min: TEXT, job: 'text'},
  {fg: 'ink-soft', on: GROUNDS, min: TEXT, job: 'secondary text'},
  {
    fg: 'ink-quiet',
    on: [...GROUNDS.filter((ground) => ground !== 'row-selected-press'), 'day-lit'],
    min: TEXT,
    job: 'second lines, captions and a disabled text button',
  },
  {fg: 'action', on: GROUNDS, min: TEXT, job: 'text buttons, badges and editable values'},
  {fg: 'positive', on: GROUNDS, min: TEXT, job: 'money in'},
  {
    fg: 'positive-quiet',
    on: ['paper', 'surface', 'day-lit'],
    min: TEXT,
    job: 'income while Bills is open',
  },
  {
    fg: 'negative',
    on: GROUNDS,
    min: TEXT,
    job: 'more than usual, a price that went up and expired access',
  },
  {
    fg: 'attention',
    on: GROUNDS.filter((ground) => ground !== 'row-selected-press'),
    min: TEXT,
    job: 'accounts without recent data, a failed sync and the dot on To do',
  },
  {
    fg: 'negative',
    on: ['negative-ground'],
    min: TEXT,
    job: 'the title of a framed failure',
  },
  {
    fg: 'attention',
    on: ['attention-ground'],
    min: TEXT,
    job: 'the title of a framed warning',
  },
  {
    fg: 'ink-quiet',
    on: ['negative-ground', 'attention-ground'],
    min: TEXT,
    job: 'the words of a framed message',
  },
  {
    fg: 'action',
    on: ['negative-ground', 'attention-ground'],
    min: TEXT,
    job: 'the action of a framed message',
  },
  {fg: 'on-action', on: ['action'], min: TEXT, job: 'the filled button’s label'},
  {fg: 'paper', on: ['ink'], min: TEXT, job: 'a notice’s text'},
  {fg: 'inverse-quiet', on: ['ink'], min: TEXT, job: 'a notice’s second line'},
  {fg: 'action-inverse', on: ['ink'], min: TEXT, job: 'a notice’s action'},
  {fg: 'negative-inverse', on: ['ink'], min: GRAPHIC, job: 'a failure’s icon'},
  {fg: 'action', on: GROUNDS, min: GRAPHIC, job: 'the focus outline'},
  {fg: 'spending', on: ['paper'], min: GRAPHIC, job: 'the spending line'},
  {fg: 'usual', on: ['paper'], min: GRAPHIC, job: 'the usual line'},
  {
    fg: 'scrollbar-thumb',
    on: ['paper'],
    min: GRAPHIC,
    job: "the page's scrollbar thumb, and every native one",
  },
  {fg: 'scrollbar-thumb-held', on: ['paper'], min: GRAPHIC, job: 'the thumb under the mouse'},
  ...CATEGORIES.map((category): Pair => ({
    fg: `category-${category}`,
    on: GROUNDS,
    min: GRAPHIC,
    job: 'category icon beside its name',
  })),
];

for (const context of CONTEXTS) {
  test(`every design colour pair is readable: ${contextName(context)}`, () => {
    const failures = designPairs.flatMap(({fg, on, min, job}) =>
      on.flatMap((ground) => {
        const ratio = contrast(designColour(fg, context), designColour(ground, context));
        return ratio < min
          ? [`${fg} on ${ground} (${job}): ${ratio.toFixed(2)}:1, needs ${min}:1`]
          : [];
      }),
    );
    expect(failures).toEqual([]);
  });
}

for (const context of CONTEXTS) {
  test(`a toned mark's icon is its own colour and stands out from its circle: ${contextName(context)}`, () => {
    const mark = utilityRule('mark-tone');
    const tones = [
      ...['positive', 'negative', 'spending', 'action'].map((name) => ({
        name,
        colour: designColour(name, context),
      })),
      ...CATEGORIES.map((category) => ({
        name: category,
        colour: designColour(`category-${category}`, context),
      })),
    ];
    expect(mark.get('color')).toBe('var(--tone)');
    const failures = tones.flatMap(({name, colour}) => {
      const ratio = contrast(
        colour,
        mixed(mark.get('background-color')!, context, () => colour),
      );
      return ratio < GRAPHIC ? [`${name}: ${ratio.toFixed(2)}:1, needs ${GRAPHIC}:1`] : [];
    });
    expect(failures).toEqual([]);
  });
}

test('no colour shares its name with a text size, because both would claim the same text-* class', () => {
  const names = (group: string) =>
    [...css.matchAll(new RegExp(`^\\s*--${group}-([a-z0-9]+(?:-[a-z0-9]+)*):`, 'gm'))].map(
      ([, name]) => name,
    );
  const sizes = new Set(names('text'));
  expect(sizes.size).toBeGreaterThan(0);
  expect(names('color').filter((name) => sizes.has(name))).toEqual([]);
});

for (const context of CONTEXTS) {
  const tagGrounds = (['paper', 'row-hover', 'row-selected', 'row-selected-hover'] as const).map(
    (name) => {
      const row = designColour(name, context);
      const tint = name.startsWith('row-selected') ? 'label-fill-tinted' : 'label-fill';
      const value = designLookup(`--color-${tint}`, context);
      const own = value === 'var(--color-label-fill)' ? '--color-label-fill' : `--color-${tint}`;
      const fill = designLookup(own, context);
      const label = fill.includes('transparent')
        ? mixed(fill.replace('transparent', `var(--color-${name})`), context, (variable) =>
            designColour(variable.replace('color-', ''), context),
          )
        : designColour(tint, context);
      return {name, row, label};
    },
  );

  test(`every tag's name and colour stand out on its label, and its colour on the page and every tinted row: ${contextName(context)}`, () => {
    const failures = tagGrounds.flatMap(({name, row, label}) => [
      ...TAGS.flatMap((tag) =>
        [row, label].map((ground) => ({
          what: `${tag} on ${ground === row ? '' : 'its label on '}${name}`,
          ratio: contrast(designColour(`tag-${tag}`, context), ground),
          min: GRAPHIC,
        })),
      ),
      {
        what: `a name on ${name}`,
        ratio: contrast(designColour('ink-soft', context), label),
        min: TEXT,
      },
    ]);
    expect(failures.filter(({ratio, min}) => ratio < min)).toEqual([]);
  });

  test(`a tag's name stands out on the label it keeps while its row is pressed: ${contextName(context)}`, () => {
    const label = mixed(
      designLookup('--color-label-fill', context).replace(
        'transparent',
        'var(--color-row-selected)',
      ),
      context,
      (variable) => designColour(variable.replace('color-', ''), context),
    );
    expect(contrast(designColour('ink-soft', context), label)).toBeGreaterThanOrEqual(TEXT);
  });

  test(`a tag's label is as strong on every tinted row as on the page: ${contextName(context)}`, () => {
    const strengths = tagGrounds.map(({name, row, label}) => ({name, by: contrast(label, row)}));
    const onPage = strengths[0].by;
    expect(strengths.filter(({by}) => by < onPage - 0.01)).toEqual([]);
  });

  test(`every tag's colour stands out in a tooltip, whose ground is the text colour: ${contextName(context)}`, () => {
    const inTooltip = utilityRule('on-ink');
    const failures = TAGS.flatMap((tag) => {
      const colour = inTooltip.get(`--color-tag-${tag}`)?.match(/^var\(--color-([\w-]+)\)$/)?.[1];
      if (!colour) return [`${tag} has no colour of its own on ink`];
      const ratio = contrast(designColour(colour, context), designColour('ink', context));
      return ratio < GRAPHIC ? [`${tag}: ${ratio.toFixed(2)}:1, needs ${GRAPHIC}:1`] : [];
    });
    expect(failures).toEqual([]);
  });

  test(`a letter reads on the solid circle of every category: ${contextName(context)}`, () => {
    const mark = utilityRule('mark-solid');
    expect(mark.get('background-color')).toBe('var(--tone, var(--color-ink-quiet))');
    expect(mark.get('color')).toBe('var(--color-paper)');
    const paper = designColour('paper', context);
    const failures = [
      {name: 'no category', colour: designColour('ink-quiet', context)},
      ...CATEGORIES.map((category) => ({
        name: category,
        colour: designColour(`category-${category}`, context),
      })),
    ].flatMap(({name, colour}) => {
      const ratio = contrast(paper, colour);
      return ratio < TEXT ? [`${name}: ${ratio.toFixed(2)}:1, needs ${TEXT}:1`] : [];
    });
    expect(failures).toEqual([]);
  });
}

for (const context of CONTEXTS)
  test(`the tip or outline of every bar stands out on the page, a chosen body does too, and stripes stand out in their bar but less than the chosen one: ${contextName(context)}`, () => {
    const strength = (name: string) =>
      (context.theme === 'dark' ? designBlocks.dark.get(name) : undefined) ??
      designBlocks.values.get(name)!;
    const colourOf = (variable: string) => designColour(variable.replace('color-', ''), context);
    const series: BarSeries[] = [
      ...(['out', 'in', 'count'] as const).map((tone) => ({label: tone, tone})),
      ...CATEGORIES.map((category) => ({
        label: category,
        tone: 'out' as const,
        colour: `var(--color-category-${category})`,
      })),
    ];
    const shadeOf = (one: BarSeries, part: BarPart, isChosen: boolean) =>
      mixed(
        barShade(one, part, isChosen).replace(/var\((--bar-[\w-]+)\)/, (_, name: string) =>
          strength(name),
        ),
        context,
        colourOf,
      );
    const page = designColour('paper', context);
    const failures = series.flatMap((one) =>
      [
        {what: 'tip', ink: shadeOf(one, 'tip', false), on: page},
        {what: 'chosen tip', ink: shadeOf(one, 'tip', true), on: page},
        {what: 'chosen body', ink: shadeOf(one, 'head', true), on: page},
        ...[false, true].map((isChosen) => ({
          what: isChosen ? 'chosen stripes' : 'stripes',
          ink: shadeOf(one, 'stripe', isChosen),
          on: shadeOf(one, 'between', isChosen),
        })),
      ].flatMap(({what, ink, on}) => {
        const ratio = contrast(ink, on);
        return ratio < GRAPHIC ? [`${one.label}, ${what}: ${ratio.toFixed(2)}:1`] : [];
      }),
    );
    expect(failures).toEqual([]);
    const competing = series.filter(
      (one) =>
        contrast(shadeOf(one, 'stripe', false), page) >= contrast(shadeOf(one, 'head', true), page),
    );
    expect(competing.map(({label}) => label)).toEqual([]);
  });

test('every design colour has a value in the dark theme of its own', () => {
  const colours = [...designBlocks.values.keys()].filter(
    (property) => property.startsWith('--color-') && /^#/.test(designBlocks.values.get(property)!),
  );
  expect(colours.filter((property) => !designBlocks.dark.has(property))).toEqual([]);
});

test("the bar of an account's share stands out from its track", () => {
  for (const context of CONTEXTS)
    expect(
      contrast(designColour('ink-soft', context), designColour('surface', context)),
      contextName(context),
    ).toBeGreaterThanOrEqual(GRAPHIC);
});
