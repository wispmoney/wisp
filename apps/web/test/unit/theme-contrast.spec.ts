import {expect, test} from 'vitest';

import {type BarPart, type BarSeries, barShade} from '@/components/charts/period-bar';

import {
  type Context,
  type Theme,
  blocks,
  css,
  designBlocks,
  designColour,
  lookup,
  mixOklab,
  mixed,
  paint,
  resolve,
  translucent,
  utility,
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
const over = (top: string, alpha: number, below: string) =>
  `#${channels(top)
    .map((c, i) => Math.round(c * alpha + channels(below)[i] * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;

type Ground = string | {color: string; alpha: number; over: Ground; oklab?: true};
type Pair = {fg: string; alpha?: number; on: Ground[]; min: 4.5 | 3; job: string};

const TEXT = 4.5;
const GRAPHIC = 3;
const PAGES = ['background', 'content', 'card', 'popover'];
const STATUSES = ['destructive', 'success', 'warning', 'info'];
const TILE_ALPHA = 0.1;
const MARK_ALPHA = 0.12;
const percent = (value: string | undefined) => Number(value?.replace('%', '')) / 100;
const STATES = ['hover', 'selection', 'selection-hover'];
const washStrengths = (theme: Theme) =>
  STATES.map((state) => percent(lookup(`--wash-${state}-strength`, theme)));
const rowStates = (theme: Theme): Ground[] =>
  washStrengths(theme).flatMap((alpha) =>
    PAGES.map((page) => ({color: 'foreground', alpha, over: page})),
  );
const SUNK: Ground[] = PAGES.map((page) => ({color: 'sunk', alpha: 1, over: page}));
const CATEGORIES = [...css.matchAll(/^\s*--color-category-([\w-]+):/gm)].map((match) => match[1]);
const TAGS = [...css.matchAll(/^\s*--color-tag-([\w-]+):/gm)].map((match) => match[1]);

test('row states wash the text colour at each theme’s strengths', () => {
  for (const state of STATES) {
    expect(css).toMatch(
      new RegExp(
        `@utility wash-${state} \\{\\s*--wash: color-mix\\(\\s*in srgb,\\s*var\\(--color-foreground\\)\\s+var\\(--wash-${state}-strength\\),\\s*transparent\\s*\\);`,
      ),
    );
  }
  expect(washStrengths('light')).toEqual([0.03, 0.05, 0.07]);
  expect(washStrengths('dark')).toEqual([0.04, 0.07, 0.1]);
});

test('the grey tile is the category tiles’ recipe: 30% as its border, 10% as its fill', () => {
  const [, border, fill] =
    css.match(
      /@utility transaction-tile \{\s*border-color: color-mix\(in oklab, var\(--color-transaction-tile-foreground\) (\d+)%, transparent\);\s*background-color: color-mix\(in oklab, var\(--color-transaction-tile-foreground\) (\d+)%, transparent\);/,
    ) ?? [];
  expect([Number(border), Number(fill)]).toEqual([30, TILE_ALPHA * 100]);
});

const pairs = (theme: Theme): Pair[] => {
  const ROW_STATES = rowStates(theme);
  return [
    {
      fg: 'foreground',
      on: [...PAGES, 'muted', ...SUNK, 'accent', 'secondary', ...ROW_STATES],
      min: TEXT,
      job: 'body text',
    },
    {
      fg: 'muted-foreground',
      on: [...PAGES, 'muted', ...SUNK, 'accent', ...ROW_STATES],
      min: TEXT,
      job: 'secondary text',
    },
    {fg: 'card-foreground', on: ['card'], min: TEXT, job: 'card text'},
    {fg: 'popover-foreground', on: ['popover'], min: TEXT, job: 'popover text'},
    {fg: 'accent-foreground', on: ['accent'], min: TEXT, job: 'hovered row text'},
    {fg: 'secondary-foreground', on: ['secondary'], min: TEXT, job: 'secondary button label'},
    {fg: 'tonal-foreground', on: ['tonal', 'tonal-hover'], min: TEXT, job: 'tonal button label'},
    {fg: 'ring', on: ['tonal'], min: GRAPHIC, job: 'focus ring beside a tonal button'},
    {fg: 'primary', on: PAGES, min: TEXT, job: 'links and accent text'},
    {fg: 'primary', on: ROW_STATES, min: TEXT, job: "a filter's value on its open menu row"},
    {fg: 'primary-foreground', on: ['primary'], min: TEXT, job: 'primary button label'},
    ...STATUSES.flatMap((status): Pair[] => [
      {
        fg: status,
        on: [...PAGES, `${status}-muted`, 'accent', ...SUNK],
        min: TEXT,
        job: `${status} text, alerts, and on a hovered or open row`,
      },
      {
        fg: 'muted-foreground',
        on: [`${status}-muted`],
        min: TEXT,
        job: `description in a ${status} alert`,
      },
      {fg: `${status}-foreground`, on: [status], min: TEXT, job: `label on a ${status} fill`},
    ]),
    {
      fg: 'warning',
      on: ROW_STATES,
      min: TEXT,
      job: '“Uncategorized” and its icon on a hovered, open or picked row',
    },
    {
      fg: 'success',
      on: ROW_STATES,
      min: TEXT,
      job: 'an income amount on a hovered, open or picked row',
    },
    {
      fg: 'bank-logo-plate-foreground',
      on: ['bank-logo-plate'],
      min: TEXT,
      job: 'bank initials on the plate',
    },
    {
      fg: 'input',
      on: [...PAGES, ...SUNK, 'accent', ...ROW_STATES],
      min: GRAPHIC,
      job: 'control borders, the open row included',
    },
    {
      fg: 'scrollbar-thumb',
      on: PAGES,
      min: GRAPHIC,
      job: 'scrollbar thumbs at rest on every surface that scrolls',
    },
    {
      fg: 'foreground',
      on: [{color: 'foreground', alpha: 0.08, over: 'content', oklab: true}],
      min: GRAPHIC,
      job: "the open phone tab's icon on its pill (`bg-foreground/8`)",
    },
    {
      fg: 'ring',
      on: [...PAGES, ...SUNK, 'accent', ...ROW_STATES],
      min: GRAPHIC,
      job: 'focus rings, inside a highlighted item too',
    },
    {
      fg: 'primary',
      on: ROW_STATES,
      min: GRAPHIC,
      job: 'chosen tile borders and the today outline on a selected wash',
    },
    {fg: 'chart-primary', on: ['card', 'background'], min: GRAPHIC, job: 'main chart series'},
    {fg: 'chart-primary', on: ['muted'], min: GRAPHIC, job: 'progress bar on its track'},
    {fg: 'chart-in', on: PAGES, min: GRAPHIC, job: 'money-in chart marks'},
    {
      fg: 'muted-foreground',
      alpha: 0.7,
      on: ['content', 'background'],
      min: GRAPHIC,
      job: 'the usual line',
    },
    {fg: 'chart-in', on: ['muted'], min: GRAPHIC, job: 'money-in bar on its track'},
    {
      fg: 'chart-secondary-edge',
      on: ['card', 'background'],
      min: GRAPHIC,
      job: 'second chart series outline',
    },
    ...(['chart-primary', 'warning'] as const).map((colour): Pair => ({
      fg: colour,
      on: ['content', 'background'],
      min: GRAPHIC,
      job: "Recurring's month bar (paid, late)",
    })),
    {fg: 'faint', on: ['card'], min: GRAPHIC, job: 'decorative icons beside text'},
    ...['transaction-tile-foreground', ...CATEGORIES.map((category) => `category-${category}`)].map(
      (colour): Pair => ({
        fg: colour,
        on: ['card', 'background', ...ROW_STATES].map((below) => ({
          color: colour,
          alpha: TILE_ALPHA,
          over: below,
        })),
        min: GRAPHIC,
        job: 'icon on its leading tile, a picked row included',
      }),
    ),
    ...CATEGORIES.map((category): Pair => ({
      fg: `category-${category}`,
      on: [...PAGES, ...ROW_STATES],
      min: GRAPHIC,
      job: 'category icon beside its name',
    })),
    ...TAGS.flatMap((tag): Pair[] => [
      {fg: 'card', on: [`tag-${tag}`], min: GRAPHIC, job: "the chosen tag colour's check"},
      {
        fg: `tag-${tag}`,
        on: [{color: `tag-${tag}`, alpha: MARK_ALPHA, over: 'card'}],
        min: GRAPHIC,
        job: 'the tag icon on its round mark',
      },
    ]),
  ];
};

const groundColour = (ground: Ground, theme: Theme): string => {
  if (typeof ground === 'string') return utility(ground, theme);
  const top = paint(ground.color, theme);
  return (ground.oklab ? mixOklab : over)(
    top.color,
    ground.alpha * top.alpha,
    groundColour(ground.over, theme),
  );
};
const groundName = (ground: Ground): string =>
  typeof ground === 'string'
    ? ground
    : `${ground.color}${ground.alpha === 1 ? '' : `/${Math.round(ground.alpha * 100)}`} on ${groundName(ground.over)}`;

for (const theme of ['light', 'dark'] as const) {
  test(`every declared colour pair is readable in the ${theme} theme`, () => {
    const failures = pairs(theme).flatMap(({fg, alpha = 1, on, min, job}) =>
      on.flatMap((ground) => {
        const below = groundColour(ground, theme);
        const ratio = contrast(over(utility(fg, theme), alpha, below), below);
        return ratio < min
          ? [`${fg} on ${groundName(ground)} (${job}): ${ratio.toFixed(2)}:1, needs ${min}:1`]
          : [];
      }),
    );
    expect(failures).toEqual([]);
  });
}

test('the agreed Wisp values sit at their roles in both themes', () => {
  const anchors: Record<Theme, Record<string, string>> = {
    light: {
      primary: '#232B66',
      'primary-foreground': '#FFFFFF',
      background: '#F1F1F3',
      content: '#F8F8F9',
      card: '#FFFFFF',
      border: '#E0E0E4',
      foreground: '#18181B',
      'muted-foreground': '#52525B',
      faint: '#8B8B94',
    },
    dark: {
      primary: '#AEB6F2',
      'primary-foreground': '#14161A',
      background: '#111113',
      content: '#151517',
      card: '#1A1A1D',
      border: '#2E2E33',
      foreground: '#EDEDEF',
      'muted-foreground': '#A9A9B1',
      faint: '#77777F',
    },
  };
  for (const theme of ['light', 'dark'] as const) {
    const actual = Object.fromEntries(
      Object.keys(anchors[theme]).map((name) => [name, utility(name, theme)]),
    );
    expect(actual, theme).toEqual(anchors[theme]);
  }
});

test('the soft fill darkens whatever it sits on, in both themes', () => {
  for (const theme of ['light', 'dark'] as const) {
    const lighter = PAGES.filter(
      (page) =>
        luminance(groundColour({color: 'sunk', alpha: 1, over: page}, theme)) >=
        luminance(utility(page, theme)),
    );
    expect(lighter, theme).toEqual([]);
  }
});

test('Tailwind colours reach the scales only through the role layer', () => {
  const reference = (value: string | undefined) => value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  const isRaw = (value: string | undefined) => value !== undefined && /^#[0-9a-f]{6}$/i.test(value);
  const isRole = (property: string) =>
    /^--(fgColor|bgColor|borderColor|focus|data|categoryColor|tagColor)-/.test(property);
  const isScale = (property: string) => !isRole(property) && isRaw(blocks.root.get(property));

  expect(blocks.theme.get('--color-*'), 'Tailwind’s default palette is cleared').toBe('initial');
  const leaks: string[] = [];
  for (const [property, value] of blocks.theme) {
    if (!property.startsWith('--color-') || property === '--color-*') continue;
    const name = reference(value);
    if (!name || isRole(name) || isScale(name)) {
      leaks.push(`${property}: ${value} is not a shadcn-layer name`);
      continue;
    }
    for (const theme of ['light', 'dark'] as const) {
      const role = reference(lookup(name, theme));
      const value = role && lookup(role, theme);
      if (!role || !isRole(role)) leaks.push(`${name} (${theme}) does not point at a role`);
      else if (!isScale(reference(value) ?? translucent(value)?.scale ?? ''))
        leaks.push(`${role} (${theme}) does not read a scale`);
    }
  }
  for (const block of [blocks.root, blocks.dark]) {
    for (const [property, value] of block) {
      if (isRaw(value) && !isScale(property) && !designBlocks.values.has(property))
        leaks.push(`${property} holds a raw colour outside the scales`);
    }
  }
  expect(leaks).toEqual([]);
});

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

const designPairs: {fg: string; on: string[]; min: 4.5 | 3; job: string}[] = [
  {fg: 'ink', on: GROUNDS, min: TEXT, job: 'text'},
  {fg: 'ink-soft', on: GROUNDS, min: TEXT, job: 'secondary text'},
  {
    fg: 'ink-quiet',
    on: [...GROUNDS.filter((ground) => ground !== 'row-selected-press'), 'day-lit'],
    min: TEXT,
    job: 'second lines, captions and a disabled text button',
  },
  {fg: 'ink-soft', on: ['label-ground'], min: TEXT, job: 'a tag’s name'},
  {fg: 'action', on: GROUNDS, min: TEXT, job: 'text buttons, badges and editable values'},
  {fg: 'positive', on: GROUNDS, min: TEXT, job: 'money in'},
  {
    fg: 'positive-quiet',
    on: ['paper', 'surface', 'day-lit'],
    min: TEXT,
    job: 'income while Bills is open',
  },
  {fg: 'negative', on: GROUNDS, min: TEXT, job: 'more than usual'},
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
        colour: utility(`category-${category}`, context.theme),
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
  test(`every tag's colour stands out on its label, the page and every tinted row: ${contextName(context)}`, () => {
    const failures = TAGS.flatMap((tag) =>
      ['label-ground', 'paper', 'row-hover', 'row-selected', 'row-selected-hover'].flatMap(
        (ground) => {
          const ratio = contrast(
            utility(`tag-${tag}`, context.theme),
            designColour(ground, context),
          );
          return ratio < GRAPHIC
            ? [`${tag} on ${ground}: ${ratio.toFixed(2)}:1, needs ${GRAPHIC}:1`]
            : [];
        },
      ),
    );
    expect(failures).toEqual([]);
  });

  test(`every tag's colour stands out in a tooltip, whose ground is the text colour: ${contextName(context)}`, () => {
    const inTooltip = utilityRule('on-ink');
    const failures = TAGS.flatMap((tag) => {
      const colour = inTooltip.get(`--color-tag-${tag}`)?.match(/^var\((--[\w-]+)\)$/)?.[1];
      if (!colour) return [`${tag} has no colour of its own on ink`];
      const ratio = contrast(resolve(colour, context.theme), designColour('ink', context));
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
        colour: utility(`category-${category}`, context.theme),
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
    const colourOf = (variable: string) =>
      variable.startsWith('color-category-')
        ? utility(variable.replace('color-', ''), context.theme)
        : designColour(variable.replace('color-', ''), context);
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

test('neighbouring parts of the bar of accounts differ, and the lightest stands out from its track', () => {
  for (const context of CONTEXTS) {
    const tones = [1, 2, 3, 4, 5, 6].map((step) => designColour(`share-${step}`, context));
    const track = designColour('surface', context);
    const where = contextName(context);
    for (const [i, tone] of tones.entries()) {
      expect(contrast(tone, track), `${where} part ${i + 1}`).toBeGreaterThanOrEqual(GRAPHIC);
      if (i > 0)
        expect(contrast(tones[i - 1], tone), `${where} beside ${i}`).toBeGreaterThanOrEqual(1.25);
    }
  }
});
