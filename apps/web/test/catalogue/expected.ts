export type Measured = Partial<{
  width: number;
  height: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  lineHeight: number;
  letterSpacing: number;
  borderRadius: string;
  columnGap: number;
  rowGap: number;
  paddingTop: number;
  paddingLeft: number;
  paddingBottom: number;
  marginLeft: number;
  marginTop: number;
  marginRight: number;
  backgroundSize: string;
  borderTopWidth: number;
  borderBottomWidth: number;
  strokeWidth: number;
  outlineStyle: string;
  outlineWidth: number;
  outlineOffset: number;
  opacity: string;
  scale: string;
  filter: string;
  justifyItems: string;
  position: string;
  textDecorationLine: string;
  textAlign: string;
  paddingRight: number;
  rotate: string;
}>;

export type Painted = Partial<{
  color: string;
  backgroundColor: string;
  borderTopColor: string;
  borderBottomColor: string;
  outlineColor: string;
  textDecorationColor: string;
}>;

export type Expectation = {
  sample: string;
  opener?: string;
  opensOnHover?: boolean;
  presses?: string;
  part?: string;
  both?: Measured;
  wide?: Measured;
  light?: Painted;
  dark?: Painted;
  lightWide?: Painted;
  darkWide?: Painted;
};

const GEIST = 'Geist Variable';
const SHEET = '[data-layer]';
const NEWSREADER = 'Newsreader Variable';
const NEWSREADER_FIGURES = 'Newsreader Figures';

const INK = {light: '#211b1f', dark: '#faf7f6', lightWide: '#221c1f', darkWide: '#faf6f7'};
const INK_SOFT = {light: '#423a40', dark: '#ede6e8', lightWide: '#4c4248', darkWide: '#ded6db'};
const INK_FAINT = {light: '#7a6f75', dark: '#887e85', lightWide: '#7a6f75', darkWide: '#887e85'};
const INK_QUIET = {light: '#6c6167', dark: '#b9adb4', lightWide: '#70646a', darkWide: '#b3a9b0'};
const ACTION = {light: '#98335a', dark: '#ffa7be', lightWide: '#97305a', darkWide: '#ffa7be'};
const PAPER = {light: '#fffdfc', dark: '#0d0c0d', lightWide: '#fffefe', darkWide: '#121113'};
const SURFACE = {light: '#f4f0f2', dark: '#211f21', lightWide: '#f4f1f2', darkWide: '#242225'};
const RULE = {light: '#ebe3e6', dark: '#302c2e', lightWide: '#ebe6e8', darkWide: '#302e31'};
const DAY_LIT = {light: '#e7e3e5', dark: '#2e2c2e', lightWide: '#e7e4e5', darkWide: '#312f32'};
const ROW_HOVER = {light: '#f6f4f3', dark: '#161516', lightWide: '#f6f5f5', darkWide: '#1b1a1c'};
const ROW_SELECTED = {light: '#f6e8ed', dark: '#241b20', lightWide: '#f7ecf0', darkWide: '#281e24'};

const TINT = {light: '#f6e8ed', dark: '#3c2b32', lightWide: '#f7ecf0', darkWide: '#35252c'};
const POSITIVE = {light: '#026956', dark: '#77d9bd', lightWide: '#026956', darkWide: '#77d9bd'};
const ROW_SELECTED_HOVER = {
  light: '#ede0e5',
  dark: '#2d2429',
  lightWide: '#eee4e8',
  darkWide: '#30272c',
};
const ROW_SELECTED_PRESS = {
  light: '#e5d8dd',
  dark: '#352d31',
  lightWide: '#e6dbdf',
  darkWide: '#392f35',
};
const ATTENTION = {
  light: '#915400',
  dark: '#f2c14e',
  lightWide: '#915400',
  darkWide: '#f2c14e',
};

type Themed = {light: string; dark: string; lightWide: string; darkWide: string};
const paint = (property: keyof Painted, value: Themed) => ({
  light: {[property]: value.light},
  dark: {[property]: value.dark},
  lightWide: {[property]: value.lightWide},
  darkWide: {[property]: value.darkWide},
});
const TRANSPARENT: Themed = {
  light: 'transparent',
  dark: 'transparent',
  lightWide: 'transparent',
  darkWide: 'transparent',
};
const paints = (...painted: ReturnType<typeof paint>[]) =>
  painted.reduce(
    (all, one) => ({
      light: {...all.light, ...one.light},
      dark: {...all.dark, ...one.dark},
      lightWide: {...all.lightWide, ...one.lightWide},
      darkWide: {...all.darkWide, ...one.darkWide},
    }),
    {light: {}, dark: {}, lightWide: {}, darkWide: {}},
  );

export const COLOURS: Record<string, Themed> = {
  ink: INK,
  'ink-soft': {light: '#423a40', dark: '#ede6e8', lightWide: '#4c4248', darkWide: '#ded6db'},
  'ink-quiet': INK_QUIET,
  'ink-faint': INK_FAINT,
  paper: PAPER,
  surface: SURFACE,
  rule: RULE,
  action: ACTION,
  'on-action': PAPER,
  tint: TINT,
  'row-hover': ROW_HOVER,
  'row-selected': ROW_SELECTED,
  'row-selected-hover': ROW_SELECTED_HOVER,
  'row-selected-press': ROW_SELECTED_PRESS,
  bone: {light: '#eae7e7', dark: '#252324', lightWide: '#ebe8e9', darkWide: '#292629'},
  spending: {light: '#c13360', dark: '#ff93ad', lightWide: '#c13360', darkWide: '#ff93ad'},
  usual: {light: '#887782', dark: '#a1919c', lightWide: '#887782', darkWide: '#978891'},
  grid: {light: '#e7dde1', dark: '#383136', lightWide: '#e7dde1', darkWide: '#393639'},
  positive: POSITIVE,
  negative: {light: '#98411d', dark: '#ffac75', lightWide: '#98411d', darkWide: '#ffac75'},
  attention: ATTENTION,
  'bank-mark-plate': {
    light: '#f4f0f2',
    dark: '#efeff1',
    lightWide: '#f4f0f2',
    darkWide: '#efeff1',
  },
  'logo-plate': {light: '#ffffff', dark: '#efeff1', lightWide: '#ffffff', darkWide: '#efeff1'},
  'ribbon-hem': {light: '#54152f', dark: '#842648', lightWide: '#54152f', darkWide: '#842648'},
  'ribbon-back': {light: '#832149', dark: '#b83866', lightWide: '#832149', darkWide: '#b83866'},
  'ribbon-turn': {light: '#bc4168', dark: '#ed759b', lightWide: '#bc4168', darkWide: '#ed759b'},
  'ribbon-rose': {light: '#ce4973', dark: '#ef86a3', lightWide: '#ce4973', darkWide: '#ef86a3'},
  'ribbon-glint': {light: '#fa93ac', dark: '#ffe1e7', lightWide: '#fa93ac', darkWide: '#ffe1e7'},
};

export const TEXT_STYLES: Expectation[] = [
  {
    sample: 'text-total',
    both: {
      fontFamily: NEWSREADER_FIGURES,
      fontSize: 56.16,
      fontWeight: '485',
      lineHeight: 58.41,
      letterSpacing: -3.089,
    },
    wide: {fontSize: 61.6, lineHeight: 64.06, letterSpacing: -3.388},
  },
  {
    sample: 'text-title',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 31.04,
      fontWeight: '485',
      lineHeight: 38.18,
      letterSpacing: -1.304,
    },
    wide: {fontSize: 32, lineHeight: 39.36, letterSpacing: -1.344},
  },
  {
    sample: 'text-step-title',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 36.27,
      fontWeight: '485',
      lineHeight: 38.81,
      letterSpacing: -1.886,
    },
    wide: {fontSize: 45.76, lineHeight: 48.96, letterSpacing: -2.38},
  },
  {
    sample: 'text-access-title',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 38.415,
      fontWeight: '500',
      lineHeight: 38.8,
      letterSpacing: -1.998,
    },
    wide: {fontSize: 60.16, lineHeight: 58.957, letterSpacing: -3.128},
  },
  {
    sample: 'text-access-intro',
    both: {
      fontFamily: GEIST,
      fontSize: 15.44,
      fontWeight: '400',
      lineHeight: 23.16,
      letterSpacing: -0.278,
    },
    wide: {fontSize: 16.8, lineHeight: 25.2, letterSpacing: -0.302},
  },
  {
    sample: 'text-heading',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 22.8,
      fontWeight: '485',
      lineHeight: 26.22,
      letterSpacing: -0.958,
    },
    wide: {fontSize: 24.8, lineHeight: 28.52, letterSpacing: -0.868},
  },
  {
    sample: 'text-subheading',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 22.24,
      fontWeight: '500',
      lineHeight: 24.46,
      letterSpacing: -0.89,
    },
  },
  {
    sample: 'text-copy',
    both: {
      fontFamily: GEIST,
      fontSize: 14.4,
      fontWeight: '400',
      lineHeight: 21.6,
      letterSpacing: -0.4,
    },
    wide: {letterSpacing: -0.261},
  },
  {
    sample: 'text-row',
    both: {
      fontFamily: GEIST,
      fontSize: 15.36,
      fontWeight: '535',
      lineHeight: 19.66,
      letterSpacing: -0.338,
    },
    wide: {fontSize: 13.76, lineHeight: 17.61, letterSpacing: -0.303},
  },
  {
    sample: 'text-detail',
    both: {
      fontFamily: GEIST,
      fontSize: 12.8,
      fontWeight: '420',
      lineHeight: 17.28,
      letterSpacing: -0.128,
    },
  },
  {
    sample: 'text-message',
    both: {
      fontFamily: GEIST,
      fontSize: 12.8,
      fontWeight: '420',
      lineHeight: 16,
      letterSpacing: -0.128,
    },
  },
  {
    sample: 'text-amount',
    both: {
      fontFamily: GEIST,
      fontSize: 15.36,
      fontWeight: '555',
      lineHeight: 18.89,
      letterSpacing: -0.384,
    },
    wide: {fontSize: 13.76, lineHeight: 16.92, letterSpacing: -0.344},
  },
  {
    sample: 'text-link',
    both: {
      fontFamily: GEIST,
      fontSize: 14.8,
      fontWeight: '535',
      lineHeight: 22.2,
      letterSpacing: -0.4,
    },
    wide: {fontSize: 13.84, fontWeight: '530', lineHeight: 20.76, letterSpacing: -0.261},
  },
  {
    sample: 'text-control',
    both: {
      fontFamily: GEIST,
      fontSize: 13.44,
      fontWeight: '530',
      lineHeight: 20.16,
      letterSpacing: -0.4,
    },
    wide: {letterSpacing: -0.261},
  },
  {
    sample: 'text-button',
    both: {
      fontFamily: GEIST,
      fontSize: 15.36,
      fontWeight: '610',
      lineHeight: 23.04,
      letterSpacing: -0.4,
    },
    wide: {fontSize: 14.5, lineHeight: 21.75, letterSpacing: -0.261},
  },
  {
    sample: 'text-identity',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 24.96,
      fontWeight: '485',
      lineHeight: 28.2,
      letterSpacing: -0.998,
    },
  },
  {
    sample: 'text-group-title',
    both: {
      fontFamily: NEWSREADER,
      fontSize: 22.24,
      fontWeight: '500',
      lineHeight: 24.46,
      letterSpacing: -0.89,
    },
    wide: {fontSize: 20.32, lineHeight: 22.35, letterSpacing: -0.813},
  },
  {
    sample: 'text-group-value',
    both: {
      fontFamily: GEIST,
      fontSize: 12.8,
      fontWeight: '440',
      lineHeight: 17.92,
      letterSpacing: -0.218,
    },
  },
  {
    sample: 'text-chip',
    both: {
      fontFamily: GEIST,
      fontSize: 13.12,
      fontWeight: '520',
      lineHeight: 19.68,
      letterSpacing: -0.197,
    },
  },
  {
    sample: 'text-meta',
    both: {
      fontFamily: GEIST,
      fontSize: 13.44,
      fontWeight: '400',
      lineHeight: 20.16,
      letterSpacing: -0.269,
    },
  },
  {
    sample: 'text-scope',
    both: {
      fontFamily: GEIST,
      fontSize: 14,
      fontWeight: '510',
      lineHeight: 21,
      letterSpacing: -0.28,
    },
    wide: {fontSize: 14.08, lineHeight: 21.12, letterSpacing: -0.282},
  },
  {
    sample: 'text-date',
    both: {
      fontFamily: GEIST,
      fontSize: 12.08,
      fontWeight: '430',
      lineHeight: 15.1,
      letterSpacing: -0.121,
    },
  },
  {
    sample: 'text-code',
    both: {
      fontFamily: GEIST,
      fontSize: 23.2,
      fontWeight: '550',
      lineHeight: 27.84,
      letterSpacing: 5.568,
    },
  },
  {
    sample: 'text-backup-code',
    both: {
      fontFamily: GEIST,
      fontSize: 17.6,
      fontWeight: '550',
      lineHeight: 26.4,
      letterSpacing: 1.408,
    },
  },
  {
    sample: 'text-cell',
    both: {
      fontFamily: GEIST,
      fontSize: 13.12,
      fontWeight: '425',
      lineHeight: 16.79,
      letterSpacing: -0.197,
    },
  },
];

const FOCUS = {
  both: {outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2},
  wide: {outlineOffset: 1},
  ...paint('outlineColor', ACTION),
};
const FOCUS_INSIDE = {
  ...FOCUS,
  both: {...FOCUS.both, outlineOffset: -2},
  wide: {outlineOffset: -2},
};
const OWN_CORNER = {both: {borderRadius: '999px'}, wide: {borderRadius: '8px'}};
const PRESS = {both: {scale: '1', opacity: '0.9'}, wide: {opacity: '0.8'}};

const FIGURE_SIZES = [
  ['total', {rest: 56.16, wide: 61.6, fitted: 14.27}],
  ['side-total', {rest: 40.32, wide: 40.32, fitted: 14.04}],
  ['figure', {rest: 40.8, wide: 33.28, fitted: 14.04}],
  ['portfolio', {rest: 18, wide: 18, fitted: 12.02}],
  ['stat', {rest: 21.12, wide: 18.56, fitted: 12.02}],
  ['amount', {rest: 15.36, wide: 13.76, fitted: 12.02}],
  ['meta', {rest: 13.44, wide: 13.44, fitted: 12.02}],
  ['control', {rest: 13.44, wide: 13.44, fitted: 12.02}],
  ['body', {rest: 14, wide: 14, fitted: 12}],
  ['body-small', {rest: 13, wide: 13, fitted: 12}],
  ['delta', {rest: 12.32, wide: 13.52, fitted: 12.02}],
  ['link', {rest: 14.8, wide: 13.84, fitted: 12.02}],
  ['detail', {rest: 12.8, wide: 12.8, fitted: 12.02}],
] as const;
const figureSizes = FIGURE_SIZES.flatMap(([size, {rest, wide, fitted}]): Expectation[] => [
  {sample: `figure-${size}`, both: {fontSize: rest}, wide: {fontSize: wide}},
  {
    sample: `figure-${size}-fitted`,
    both: {fontSize: fitted},
    wide: {fontSize: Math.min(wide, fitted)},
  },
]);
const statLines = ['figure-stat', 'figure-stat-fitted'].map((sample) => ({
  sample,
  both: {lineHeight: 25.34},
  wide: {lineHeight: 22.27},
}));

const GROCERIES = {
  light: '#038654',
  dark: '#65c692',
  lightWide: '#038654',
  darkWide: '#65c692',
};

const SOLID_MARKS: [string, Themed][] = [
  ['mark-payment', GROCERIES],
  ['mark-merchant', GROCERIES],
  ['mark-payment-neutral', INK_QUIET],
  ['mark-merchant-neutral', INK_QUIET],
];

export const COMPONENTS: Record<string, Expectation[]> = {
  Marks: [
    ...SOLID_MARKS.map(([sample, colour]) => ({
      sample,
      part: ':scope > *',
      both: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      ...paints(paint('backgroundColor', colour), paint('color', PAPER)),
    })),
    {
      sample: 'mark-logo',
      both: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      ...paint('backgroundColor', COLOURS['logo-plate']),
    },
    {
      sample: 'mark-tag',
      part: ':scope > *',
      both: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      light: {color: '#6a81c4'},
      dark: {color: '#849ddd'},
      lightWide: {color: '#6a82c4'},
      darkWide: {color: '#849ddd'},
    },
  ],
  'Primary button': [
    {
      sample: 'primary',
      both: {height: 48, borderRadius: '999px', columnGap: 10, fontFamily: GEIST, fontSize: 15.36},
      wide: {height: 40, borderRadius: '8px', fontSize: 14.5},
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {sample: 'primary-hover', both: {filter: 'brightness(0.93)'}},
    {sample: 'primary-press', ...PRESS},
    {sample: 'primary-disabled', both: {opacity: '0.5'}},
    {
      sample: 'primary-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
    {
      sample: 'primary-focus-outside',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
    {sample: 'primary-busy-press', both: {scale: 'none', opacity: '1', filter: 'none'}},
    {sample: 'primary-busy', part: 'svg', both: {width: 18, height: 18}},
  ],
  'Soft button': [
    {
      sample: 'soft',
      both: {height: 44, borderRadius: '999px', paddingLeft: 13, columnGap: 6, borderTopWidth: 0},
      wide: {height: 36, borderRadius: '8px', columnGap: 9, borderTopWidth: 1},
      ...paints(paint('color', INK), {
        light: {backgroundColor: SURFACE.light},
        dark: {backgroundColor: SURFACE.dark},
        lightWide: {backgroundColor: PAPER.lightWide, borderTopColor: '#ebe6e8'},
        darkWide: {backgroundColor: PAPER.darkWide, borderTopColor: '#302e31'},
      }),
    },
    {
      sample: 'soft-hover',
      light: {color: INK.light},
      dark: {color: INK.dark},
      lightWide: {color: ACTION.lightWide},
      darkWide: {color: ACTION.darkWide},
    },
    {sample: 'soft', part: 'svg', both: {width: 14, height: 14}, wide: {width: 15, height: 15}},
    {
      sample: 'soft-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, ...OWN_CORNER.both},
      wide: {...FOCUS_INSIDE.wide, ...OWN_CORNER.wide},
    },
    {sample: 'soft-press', ...PRESS},
    {
      sample: 'soft-busy',
      part: 'svg',
      both: {width: 14, height: 14},
      wide: {width: 15, height: 15},
    },
  ],
  'Text link': [
    {
      sample: 'link-text',
      both: {
        height: 44,
        columnGap: 4,
        paddingLeft: 12,
        marginRight: -12,
        fontSize: 14.8,
        textDecorationLine: 'none',
      },
      wide: {height: 34, columnGap: 6, fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {sample: 'link-text', part: 'svg', both: {width: 16, height: 16}},
    {
      sample: 'link-text-wrapped',
      part: 'svg',
      both: {width: 16, height: 16, marginLeft: 4},
      wide: {marginLeft: 6},
    },
    {sample: 'link-text-hover', both: {textDecorationLine: 'underline'}},
    {
      sample: 'link-quiet',
      both: {height: 44, fontSize: 14.8, textDecorationLine: 'none'},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', INK_QUIET),
    },
    {sample: 'link-quiet-hover', ...paint('color', ACTION)},
    {sample: 'link-quiet-focus', part: '::after', ...FOCUS_INSIDE},
    {
      sample: 'link-quiet-current',
      ...paints(paint('color', INK), paint('textDecorationColor', ACTION)),
      both: {textDecorationLine: 'underline'},
    },
    {
      sample: 'link-list',
      both: {height: 44, paddingTop: 4, fontFamily: GEIST},
      wide: {height: 34},
      ...paint('color', INK_SOFT),
    },
    {sample: 'link-list-hover', ...paint('color', ACTION)},
    {sample: 'link-list-focus', part: '::after', ...FOCUS_INSIDE},
    {
      sample: 'link-text-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '8px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '6px'},
    },
  ],
  'Text button': [
    {
      sample: 'text',
      both: {
        height: 44,
        columnGap: 4,
        paddingLeft: 12,
        marginRight: -12,
        fontSize: 14.8,
        textDecorationLine: 'none',
      },
      wide: {height: 34, columnGap: 6, fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {sample: 'text-hover', both: {textDecorationLine: 'underline'}},
    {sample: 'text-disabled', ...paint('color', INK_QUIET)},
    {sample: 'text-waiting', ...paint('color', INK_QUIET)},
    {sample: 'text-quiet', ...paint('color', INK_QUIET)},
    {sample: 'text-ink', both: {opacity: '1'}, ...paint('color', INK)},
    {sample: 'text-ink-locked', both: {opacity: '0.5'}, ...paint('color', INK)},
    {
      sample: 'text-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '8px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '6px'},
    },
    {sample: 'text-busy', part: 'svg', both: {width: 16, height: 16}, ...paint('color', ACTION)},
    {
      sample: 'text-busy',
      part: ':scope > span > span:last-child',
      both: {justifyItems: 'start', position: 'absolute'},
    },
    {sample: 'text-busy-label', part: ':scope > span > span:first-child', both: {opacity: '0'}},
    {
      sample: 'text-busy-blank',
      part: ':scope > span > span:last-child',
      both: {position: 'absolute'},
    },
    {
      sample: 'text-busy-middle',
      both: {height: 44, width: 103.4, columnGap: 4},
      wide: {height: 34, width: 103.6, columnGap: 6},
      ...paint('color', ACTION),
    },
    {sample: 'text-busy-middle', part: ':scope > span:first-child', both: {opacity: '0'}},
    {sample: 'text-busy-middle', part: ':scope > span:last-child', both: {position: 'absolute'}},
    {sample: 'text-busy-label', part: ':scope > span > span:nth-child(2)', both: {opacity: '1'}},
  ],
  'Note button': [
    {
      sample: 'note',
      both: {
        height: 44,
        columnGap: 6,
        paddingLeft: 0,
        fontSize: 13.44,
        textDecorationLine: 'none',
      },
      wide: {height: 34},
      ...paint('color', INK_QUIET),
    },
    {sample: 'note', part: 'svg', both: {width: 16, height: 16}},
    {sample: 'note-hover', both: {textDecorationLine: 'underline'}, ...paint('color', INK)},
    {sample: 'note-focus', part: '::after', both: {outlineStyle: 'solid'}},
    {sample: 'note-press', ...paint('color', INK)},
  ],
  'Button inside a sentence': [
    {
      sample: 'inline',
      both: {
        height: 22,
        paddingLeft: 6,
        marginRight: -6,
        fontSize: 14.8,
        textDecorationLine: 'none',
      },
      wide: {fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {sample: 'inline-hover', both: {textDecorationLine: 'underline'}},
    {sample: 'inline-disabled', ...paint('color', INK_QUIET)},
    {sample: 'inline-waiting', ...paint('color', INK_QUIET)},
    {
      sample: 'inline-focus',
      ...FOCUS,
      both: {...FOCUS.both, outlineOffset: -2, borderRadius: '8px'},
      wide: {outlineOffset: -2, borderRadius: '6px'},
    },
    {sample: 'inline-focus', part: '::after', both: {outlineStyle: 'none'}},
    {sample: 'inline-busy', part: 'svg', both: {width: 16, height: 16}, ...paint('color', ACTION)},
  ],
  'Header button': [
    {sample: 'header', both: {height: 44}, wide: {height: 36}, ...paint('color', ACTION)},
    {sample: 'header-disabled', ...paint('color', INK_QUIET)},
    {sample: 'header-waiting', ...paint('color', INK_QUIET)},
    {
      sample: 'header-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '8px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '6px'},
    },
    {sample: 'header-busy', part: 'svg', both: {width: 16, height: 16}, ...paint('color', ACTION)},
    {
      sample: 'header-busy',
      part: ':scope > span > span:last-child',
      both: {justifyItems: 'center', position: 'absolute'},
    },
    {sample: 'header-busy', part: ':scope > span > span:first-child', both: {opacity: '0'}},
  ],
  'Icon button': [
    {
      sample: 'icon-locked',
      both: {width: 44, height: 44, opacity: '0.5'},
      wide: {width: 36, height: 36},
      ...paint('color', INK),
    },
    {
      sample: 'icon',
      both: {width: 44, height: 44, borderRadius: '999px'},
      wide: {width: 36, height: 36, borderRadius: '8px'},
      ...paints(paint('backgroundColor', TRANSPARENT), paint('color', INK)),
    },
    {sample: 'icon', part: 'svg', both: {width: 21, height: 21}, wide: {width: 18, height: 18}},
    {sample: 'icon-hover', part: '::after', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'icon-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, ...OWN_CORNER.both},
      wide: {...FOCUS_INSIDE.wide, ...OWN_CORNER.wide},
    },
    {sample: 'icon-press', ...PRESS},
    {sample: 'icon-press', part: '::after', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'icon-link',
      both: {width: 44, height: 44, borderRadius: '999px'},
      wide: {width: 36, height: 36, borderRadius: '8px'},
      ...paint('color', INK),
    },
    {sample: 'icon-link-hover', part: '::after', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'icon-link-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, ...OWN_CORNER.both},
      wide: {...FOCUS_INSIDE.wide, ...OWN_CORNER.wide},
    },
    {sample: 'icon-link-press', ...PRESS},
    {sample: 'icon-link-press', part: '::after', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'icon-link-mark',
      both: {width: 8, height: 8},
      ...paint('backgroundColor', COLOURS.negative),
    },
  ],
  Badge: [
    {
      sample: 'badge',
      both: {height: 24.16, paddingLeft: 8, fontSize: 13.44, borderRadius: '3.35544e+07px'},
      ...paints(paint('backgroundColor', COLOURS.tint), paint('color', ACTION)),
    },
    {
      sample: 'badge-neutral',
      ...paints(paint('backgroundColor', SURFACE), paint('color', COLOURS['ink-soft'])),
    },
    {
      sample: 'badge-count',
      both: {height: 18, fontSize: 10.56, fontWeight: '640'},
      ...paints(paint('backgroundColor', ACTION), paint('color', COLOURS['on-action'])),
    },
  ],
  Navigation: [
    {
      sample: 'nav',
      both: {height: 58, borderRadius: '48px', paddingTop: 5},
      wide: {height: 74, borderRadius: '0px', paddingTop: 0, columnGap: 26.88},
    },
    {
      sample: 'nav',
      part: '[data-dock-surface]',
      both: {height: 58, borderRadius: '48px', borderTopWidth: 1},
      wide: {height: 0, borderRadius: '0px'},
    },
    {
      sample: 'nav',
      part: '[data-tab-highlight]',
      both: {height: 48, borderRadius: '40px'},
      wide: {height: 0},
    },
    {sample: 'wordmark-link', part: 'a', both: {height: 35}},
    {sample: 'wordmark-link-focus', part: '::after', ...FOCUS_INSIDE},
    {sample: 'wordmark-link-press', ...PRESS},
    {
      sample: 'nav-current',
      both: {height: 48, fontSize: 11.52, fontWeight: '640', borderRadius: '40px'},
      wide: {height: 74, fontSize: 14.56, fontWeight: '530', columnGap: 8, borderRadius: '6px'},
      ...paint('color', ACTION),
    },
    {
      sample: 'nav-current',
      part: 'svg',
      both: {width: 24, height: 24},
      wide: {width: 17, height: 17},
    },
    {
      sample: 'nav-current',
      part: '::before',
      lightWide: {backgroundColor: ACTION.lightWide},
      darkWide: {backgroundColor: ACTION.darkWide},
    },
    {
      sample: 'nav-item',
      both: {fontSize: 11.52, fontWeight: '530', letterSpacing: -0.173},
      wide: {fontSize: 14.56, letterSpacing: -0.408},
      ...paints(
        paint('backgroundColor', TRANSPARENT),
        paint('color', {...INK_QUIET, lightWide: '#4c4248', darkWide: '#ded6db'}),
      ),
    },
    {
      sample: 'profile',
      both: {width: 44, height: 44, fontSize: 15.04, fontWeight: '630', borderTopWidth: 3},
      wide: {width: 34, height: 34, fontSize: 13.6, borderTopWidth: 0},
      ...paints(paint('backgroundColor', COLOURS.tint), paint('color', ACTION)),
    },
    {sample: 'nav-hover', ...paint('color', ACTION)},
    {sample: 'nav-focus', part: '::after', ...FOCUS, wide: FOCUS_INSIDE.wide},
    {sample: 'nav-press', ...PRESS},
    {
      sample: 'profile-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS_INSIDE.both, borderRadius: '3.35544e+07px'},
    },
    {sample: 'profile-press', ...PRESS},
    {
      sample: 'profile-current',
      ...paints(paint('backgroundColor', ACTION), paint('color', COLOURS['on-action'])),
    },
    {
      sample: 'profile-current',
      part: 'span',
      wide: {width: 34, height: 2},
      lightWide: {backgroundColor: ACTION.lightWide},
      darkWide: {backgroundColor: ACTION.darkWide},
    },
    {sample: 'wordmark', both: {height: 35}},
  ],
  Symbol: [
    {sample: 'symbol-link', both: {width: 32, height: 32}},
    {sample: 'symbol-message', both: {width: 64, height: 64}},
    {sample: 'symbol-splash', both: {width: 80, height: 80}},
  ],
  'Line for old figures': [
    ...['bar', 'bar-stale', 'strip', 'strip-stale'].map((sample) => ({
      sample: `state-line-${sample}`,
      part: '[data-state-line]',
      both: {height: 16, fontSize: 12.8, fontWeight: '420'},
      ...paint('color', INK_QUIET),
    })),
    {sample: 'state-line-bar', part: 'svg', both: {width: 16.4, height: 16.4}},
    {sample: 'state-line-strip', part: 'svg', both: {width: 14.1, height: 14.1}},
    {sample: 'state-line-bar-narrow', part: '[data-state-line]', both: {height: 32}},
    {sample: 'state-line-strip-narrow', part: '[data-state-line]', both: {height: 32}},
  ],
  Card: [
    {
      sample: 'card',
      both: {borderRadius: '14px', paddingLeft: 16, paddingTop: 8},
      wide: {borderRadius: '8px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'card',
      part: 'h3',
      both: {fontSize: 15.36},
      wide: {fontSize: 13.76},
      ...paint('color', INK),
    },
    {sample: 'card', part: 'p', both: {fontSize: 12.8}, ...paint('color', INK_QUIET)},
  ],
  Row: [
    {
      sample: 'row',
      both: {height: 64, columnGap: 12, fontSize: 15.36},
      wide: {height: 51, columnGap: 11, fontSize: 13.76},
      ...paints(paint('color', INK), paint('backgroundColor', TRANSPARENT)),
    },
    {
      sample: 'row',
      part: '[aria-hidden]',
      both: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      ...paint('backgroundColor', SURFACE),
    },
    {sample: 'row', part: '[aria-hidden] svg', both: {width: 19.89}, wide: {width: 16.32}},
    {
      sample: 'row',
      part: ':scope > span:last-child',
      both: {fontSize: 15.36, fontWeight: '555'},
      wide: {fontSize: 13.76},
      ...paint('color', INK),
    },
    {sample: 'row-hover', part: '::before', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'row',
      part: ':scope > span:first-child > span:not([aria-hidden])',
      both: {height: 39.94},
      wide: {height: 37.89},
    },
    {sample: 'row-press', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {
      sample: 'row-focus',
      part: '::before',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '11px'},
    },
    {sample: 'row-disabled', both: {opacity: '0.5'}},
    {
      sample: 'row-disabled',
      part: '::before',
      ...paint('backgroundColor', TRANSPARENT),
    },
    {sample: 'row-disabled-open', both: {opacity: '0.5'}},
    {sample: 'row-disabled-open', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'row-selected', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {
      sample: 'row-selected-hover',
      part: '::before',
      ...paint('backgroundColor', COLOURS['row-selected-hover']),
    },
    {
      sample: 'row-selected-press',
      part: '::before',
      ...paint('backgroundColor', COLOURS['row-selected-press']),
    },
    {
      sample: 'row-selected-press',
      part: ':scope > span:first-child > span:not([aria-hidden]) > span:last-child',
      ...paint('color', COLOURS['ink-soft']),
    },
    {
      sample: 'row-selected-hover',
      part: ':scope > span:first-child > span:not([aria-hidden]) > span:last-child',
      ...paint('color', INK_QUIET),
    },
    {sample: 'row-incoming', part: ':scope > span:last-child', ...paint('color', COLOURS.positive)},
    {sample: 'row-long', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'row-whole-detail',
      both: {height: 64, paddingLeft: 0},
      wide: {height: 51},
    },
    {
      sample: 'row-whole-detail',
      part: '[data-value] + span',
      both: {position: 'static', width: 42.2},
    },
    {
      sample: 'row-whole-detail-alone',
      both: {height: 64, paddingLeft: 0},
      wide: {height: 51},
    },
    {
      sample: 'row-whole-detail-alone',
      part: '[data-value] + span',
      both: {position: 'absolute', width: 1},
    },
    {
      sample: 'row-whole-detail-under',
      both: {height: 64, paddingLeft: 51},
      wide: {height: 51, paddingLeft: 43},
    },
    {
      sample: 'row-whole-detail-under',
      part: '[data-value] + span',
      both: {position: 'absolute', width: 1},
    },
    {
      sample: 'mark-target',
      both: {width: 37, height: 37},
      wide: {width: 32, height: 32},
    },
    {sample: 'mark-cell', both: {width: 23, height: 23}},
    {sample: 'mark-cell', part: 'svg', both: {width: 14, height: 14, strokeWidth: 2.1}},
    {
      sample: 'mark-tone',
      light: {backgroundColor: '#e1ebe8', color: '#026956'},
      dark: {backgroundColor: '#1a2522', color: '#77d9bd'},
      lightWide: {backgroundColor: '#e1ecea', color: '#026956'},
      darkWide: {backgroundColor: '#1e2927', color: '#77d9bd'},
    },
  ],
  'Totals and headings': [
    {
      sample: 'total',
      part: ':scope > span',
      both: {height: 65.13, fontFamily: NEWSREADER_FIGURES, fontSize: 56.16, paddingTop: 6.74},
      wide: {height: 71.44, fontSize: 61.6, paddingTop: 7.39},
      ...paint('color', INK),
    },
    {
      sample: 'total',
      part: ':scope > span > span',
      both: {fontSize: 38.19},
      wide: {fontSize: 41.89},
    },
    {
      sample: 'total-fitted',
      part: ':scope > span',
      both: {width: 150.06, height: 31.92, fontSize: 27.53},
    },
    {
      sample: 'figure-pair',
      part: ':scope > :last-child',
      both: {width: 154.59, paddingLeft: 20.16},
    },
    {
      sample: 'figure-pair-wrapped',
      part: ':scope > :last-child',
      both: {width: 176, paddingLeft: 0},
    },
    ...figureSizes,
    ...statLines,
    {sample: 'figure-line', part: '.figure', both: {width: 148}},
    {sample: 'figure-line-wrapped', part: '.figure', both: {width: 176}},
    {sample: 'figure-column', part: ':scope > :last-child', both: {width: 88}},
    {
      sample: 'figure-column-wide',
      part: ':scope > :last-child',
      both: {width: 143.16},
      wide: {width: 128.24},
    },
    {
      sample: 'money-words',
      part: '.figure',
      both: {fontSize: 14.8},
      wide: {fontSize: 13.84},
    },
    {sample: 'money-words-fitted', part: '.figure', both: {fontSize: 12.02}},
    {sample: 'hold-room', both: {width: 176, height: 86.44}},
    {
      sample: 'hold-room-end',
      part: ':scope > div',
      both: {justifyItems: 'end', width: 117.16},
      wide: {width: 119.61},
    },
    {
      sample: 'scroll-focus',
      part: ':scope > div::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '8px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '6px'},
    },
    {
      sample: 'page-title',
      part: 'h1',
      both: {height: 44, fontSize: 31.04, paddingTop: 3.72},
      wide: {height: 43.19, fontSize: 32, paddingTop: 3.84},
      ...paint('color', INK),
    },
    {
      sample: 'section-heading',
      part: 'h2',
      both: {height: 30.3, fontSize: 22.8, paddingTop: 4.1},
      wide: {height: 32.97, fontSize: 24.8, paddingTop: 4.46},
      ...paint('color', INK),
    },
    {sample: 'section-heading', part: 'h2 + span', both: {marginRight: -3}},
    {
      sample: 'section-heading-long',
      part: ':scope > div',
      both: {height: 94.7},
      wide: {height: 73.48},
    },
  ],
  'Line chart': [
    {sample: 'spending-chart', part: '[role="slider"]', both: {height: 189}, wide: {height: 216}},
    {
      sample: 'spending-chart',
      part: ':scope > div > div > span',
      both: {fontSize: 11.52, fontWeight: '440'},
      wide: {fontSize: 12.4},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'spending-chart',
      part: '[data-chart-pin]',
      both: {height: 30, fontSize: 12.56, fontWeight: '600'},
      ...paint('color', INK),
    },
    {
      sample: 'spending-chart',
      part: '[data-chart-guide] > span',
      both: {width: 13, height: 13},
      ...paint('backgroundColor', {
        light: '#c13360',
        dark: '#ff93ad',
        lightWide: '#c13360',
        darkWide: '#ff93ad',
      }),
    },
  ],
  'Period bars': [
    {
      sample: '[data-bars="Every state"]',
      part: '[role="slider"]',
      both: {height: 189},
      wide: {height: 216},
    },
    {
      sample: '[data-bars="Every state"]',
      part: '[data-chart-reading] p',
      both: {fontFamily: GEIST, fontSize: 13.44},
      ...paint('color', INK_QUIET),
    },
    {
      sample: '[data-bars="Every state"]',
      part: '[data-chart-reading] b',
      both: {fontWeight: '600'},
      ...paint('color', INK),
    },
    {
      sample: '[data-bars="Twelve months, money out and in"]',
      part: '[data-bar-mark]',
      both: {width: 8, height: 12},
    },
    {
      sample: '[data-bars="Every state"]',
      part: 'ul',
      both: {fontFamily: GEIST, fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
  ],
  'Report table': [
    {
      sample: SHEET,
      opener: '[data-bars="Every state"] button',
      part: 'tbody th',
      both: {fontFamily: GEIST, fontSize: 12.8, fontWeight: '400'},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: '[data-bars="Every state"] button',
      part: 'thead tr',
      ...paint('color', INK_QUIET),
    },
    {
      sample: SHEET,
      opener: '[data-bars="Every state"] button',
      part: 'tbody a',
      ...paint('color', ACTION),
    },
  ],
  'Period and account choosers': [
    {
      sample: SHEET,
      opener: 'choose-period',
      part: 'form [role="status"]',
      both: {fontFamily: GEIST, fontSize: 15.36},
      wide: {fontSize: 14.4},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: 'Choose accounts',
      part: '[aria-pressed]',
      both: {height: 52.3125, columnGap: 12},
      wide: {height: 50.875},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: 'Choose accounts',
      part: '[role="status"]',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
  ],
  'Report notes': [
    {
      sample: '[data-notes="Accounts chosen"]',
      part: 'p',
      both: {fontFamily: GEIST, fontSize: 13.44},
      ...paint('color', INK_SOFT),
    },
    {
      sample: '[data-notes="Accounts chosen"]',
      part: 'a, button',
      ...paint('color', ACTION),
    },
  ],
  Loading: [
    {sample: 'bones', part: '[data-bone-row]', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'bones',
      part: '.row-bones',
      both: {height: 39.94, backgroundSize: '38px 38px, 32% 13px, 44% 9px, 17% 13px'},
      wide: {height: 38},
    },
    {
      sample: 'bones',
      part: '[data-bone-row]:nth-child(2) .row-bones',
      both: {backgroundSize: '38px 38px, 22% 13px, 44% 9px, 17% 13px'},
    },
    {sample: 'bones-large', part: '[data-bone-row]', both: {height: 64}, wide: {height: 56}},
    {sample: 'bones-columns', part: '[data-bone-row]', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'bones-columns',
      part: ':scope > div > div',
      wide: {columnGap: 40},
    },
    {
      sample: 'bones-still',
      part: '[data-bone-row]',
      both: {height: 64},
      wide: {height: 51},
    },
  ],
  'Empty state': [
    {
      sample: 'page-message',
      part: 'h2',
      both: {fontFamily: NEWSREADER, fontSize: 22.8},
      wide: {fontSize: 24.8},
      ...paint('color', INK),
    },
    {
      sample: 'page-message',
      part: 'p',
      both: {fontFamily: GEIST, fontSize: 14.4},
      ...paint('color', INK_QUIET),
    },
    {sample: 'fills-in', part: 'li > div', both: {columnGap: 12}, wide: {columnGap: 11}},
    {sample: 'empty', part: ':scope > div', both: {paddingTop: 56, paddingBottom: 24}},
    {sample: 'empty', part: 'svg', both: {width: 24, height: 24}, ...paint('color', ACTION)},
    {sample: 'empty', part: 'h2', both: {height: 27.11, fontSize: 22.24}, ...paint('color', INK)},
    {
      sample: 'empty',
      part: 'p',
      both: {height: 21.61, fontSize: 14.4},
      ...paint('color', INK_QUIET),
    },
    {sample: 'page-state', part: 'h3', both: {fontFamily: NEWSREADER, fontSize: 22.24}},
    {
      sample: 'full-page',
      part: 'h1',
      both: {fontFamily: NEWSREADER, fontSize: 22.24},
      ...paint('color', INK),
    },
    {sample: 'section-state', part: ':scope > div', both: {paddingTop: 24, paddingBottom: 16}},
    {
      sample: 'section-state',
      part: 'h3',
      both: {fontFamily: GEIST, fontWeight: '535'},
      ...paint('color', INK),
    },
  ],

  'Sheet and popover': [
    {
      sample: SHEET,
      opener: 'filters-open',
      both: {borderRadius: '28px 28px 0px 0px', paddingTop: 14, paddingBottom: 12, width: 390},
      wide: {borderRadius: '20px', paddingTop: 8, paddingLeft: 18, paddingBottom: 16, width: 370},
      ...paint('backgroundColor', PAPER),
    },
    {
      sample: SHEET,
      opener: 'filters-open',
      part: 'header',
      both: {marginTop: 0},
      wide: {marginTop: 6},
    },
    {
      sample: SHEET,
      opener: 'filters-open',
      part: 'h2',
      both: {fontFamily: GEIST, fontSize: 17.44, fontWeight: '580', letterSpacing: -0.61},
      wide: {fontSize: 16.64, letterSpacing: -0.582},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: 'filters-open',
      part: 'header > button:last-child',
      both: {width: 36, height: 36},
      wide: {borderRadius: '8px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: SHEET,
      opener: 'filters-open',
      part: 'footer button:last-child',
      both: {height: 48},
      wide: {height: 40},
      ...paint('backgroundColor', ACTION),
    },
  ],
  'Tall layer': [
    {
      sample: SHEET,
      opener: 'tall-open',
      both: {borderRadius: '28px 28px 0px 0px', paddingTop: 14, paddingBottom: 12, width: 390},
      wide: {borderRadius: '20px', paddingTop: 8, paddingLeft: 24, paddingBottom: 8, width: 460},
      ...paint('backgroundColor', PAPER),
    },
    {
      sample: SHEET,
      opener: 'tall-open',
      part: 'header',
      both: {marginTop: 0},
      wide: {marginTop: 8},
    },
    {sample: SHEET, opener: 'tall-open', part: '[data-progress]', both: {height: 2}},
    {
      sample: SHEET,
      opener: 'tall-open',
      part: '[data-progress] > div',
      ...paint('backgroundColor', ACTION),
    },
  ],
  'Layer that is already open': [
    {
      sample: SHEET,
      opener: 'already-open',
      both: {borderRadius: '28px 28px 0px 0px', paddingTop: 14, paddingBottom: 12, width: 390},
      wide: {borderRadius: '20px', paddingTop: 8, paddingLeft: 18, paddingBottom: 16, width: 370},
      ...paint('backgroundColor', PAPER),
    },
  ],
  Menu: [
    {
      sample: SHEET,
      opener: 'menu-open',
      part: '[data-option]',
      both: {height: 53, fontSize: 15.2, fontWeight: '530', columnGap: 16},
      wide: {height: 42, fontSize: 14.4},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: 'menu-open',
      part: '[data-option] > .ml-auto.text-right',
      both: {fontSize: 12.8, fontWeight: '420', textAlign: 'right'},
      ...paint('color', INK_QUIET),
    },
    {
      sample: SHEET,
      opener: 'menu-open',
      part: '[data-option]:is([aria-pressed="true"], [aria-checked="true"])',
      ...paint('color', ACTION),
    },
    {
      sample: SHEET,
      opener: 'menu-open',
      part: '[data-option]:is(:disabled, [data-disabled]):not(:has(> span))',
      both: {opacity: '0.5'},
    },
    {
      sample: SHEET,
      opener: 'menu-open',
      part: '[data-option]:is(:disabled, [data-disabled]):has(> span)',
      both: {height: 53, opacity: '1'},
      wide: {height: 50.88},
      ...paint('color', INK_QUIET),
    },
    {
      sample: SHEET,
      opener: 'menu-focus-open',
      part: '[data-force="focus"]',
      wide: {...FOCUS_INSIDE.both, borderRadius: '6px'},
      lightWide: {outlineColor: ACTION.lightWide},
      darkWide: {outlineColor: ACTION.darkWide},
    },
  ],
  'Choice list': [
    {
      sample: 'search-loading',
      part: '[role="status"] > :last-child',
      both: {height: 51, columnGap: 12},
      wide: {height: 44},
    },
    {
      sample: 'search-loading',
      part: '[role="status"] > :last-child > :first-child',
      both: {width: 32, height: 32},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'search-tags',
      part: '[role="option"] > :first-child',
      both: {width: 32, height: 32},
      light: {color: '#6a81c4'},
      dark: {color: '#849ddd'},
      lightWide: {color: '#6a82c4'},
      darkWide: {color: '#849ddd'},
    },
    {sample: 'add-tag', both: {height: 44, marginLeft: -12, paddingLeft: 12}, wide: {height: 34}},
    {
      sample: 'choice-bones',
      part: '[role="status"] > :last-child',
      both: {height: 52.3125, columnGap: 12},
      wide: {height: 50.875},
    },
    {
      sample: 'choice-bones',
      part: '[role="status"] > :last-child > :first-child',
      both: {width: 31, height: 31},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'choice-bones',
      part: '[role="status"] > :last-child > :last-child',
      both: {width: 19, height: 19, borderRadius: '6px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'choice-bones-leading-on',
      part: '[role="status"] > :last-child',
      both: {height: 51, columnGap: 12},
      wide: {height: 44},
    },
    {
      sample: 'choice-bones-leading-on',
      part: '[role="status"] > :last-child > :first-child',
      both: {width: 31, height: 31},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'choice-bones-leading-on',
      part: '[role="status"] > :last-child > svg',
      both: {width: 16, height: 16},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'choice',
      both: {height: 51, fontSize: 15.36, fontWeight: '490', columnGap: 12},
      wide: {height: 44, fontSize: 14.4},
      ...paints(paint('color', INK), paint('backgroundColor', TRANSPARENT)),
    },
    {sample: 'choice-checked', part: ':scope > span', ...paint('color', ACTION)},
    {
      sample: 'choice-focus',
      part: '::before',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '9px'},
    },
    {sample: 'choice-hover', part: '::before', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'choice-many',
      part: '[data-tick]',
      both: {width: 19, height: 19, borderRadius: '6px'},
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {
      sample: 'choice-many-off',
      part: '[data-tick]',
      both: {width: 19, height: 19},
      ...paint('backgroundColor', TRANSPARENT),
    },
    {sample: 'choice-many', part: ':scope > span:first-child', both: {width: 32, height: 32}},
    ...['choice-key', 'choice-press-saving', 'choice-press-failed'].map((sample) => ({
      sample,
      both: {height: 51},
      wide: {height: 44},
    })),
    {sample: 'choice-key', part: ':scope > span:last-child', both: {width: 20, height: 20}},
    {
      sample: 'choice-key',
      part: '[data-key-hint]',
      wide: {height: 20, fontSize: 10.56},
      ...paint('color', INK_QUIET),
    },
    {sample: 'choice-press-saving', part: '[data-saving]', ...paint('color', INK_QUIET)},
    {
      sample: 'choice-press-failed',
      part: '.text-negative',
      ...paint('color', COLOURS.negative),
    },
    {sample: 'choice-long', both: {width: 256, height: 58.06}, wide: {height: 55.22}},
    ...['choice-detail', 'choice-saving', 'choice-failed'].map((sample) => ({
      sample,
      both: {height: 52.31, opacity: '1'},
      wide: {height: 50.88},
    })),
    {
      sample: 'choice-detail',
      part: '.text-detail',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    {sample: 'choice-detail-two', both: {height: 69.57}, wide: {height: 68.14}},
    {
      sample: 'choice-failed',
      part: '.text-negative',
      ...paint('color', COLOURS.negative),
    },
    {sample: 'choice-offline', both: {height: 52.31, opacity: '0.5'}, wide: {height: 50.88}},
    {
      sample: 'choice-step',
      both: {height: 51, fontSize: 15.36},
      wide: {height: 44, fontSize: 14.4},
      ...paint('color', INK),
    },
    {
      sample: 'choice-step',
      part: ':scope > span > span:last-child',
      both: {height: 17.27, fontSize: 12.8},
      ...paint('color', ACTION),
    },
    ...['choice-step-empty', 'choice-step-long', 'choice-step-unbroken'].map((sample) => ({
      sample,
      both: {width: 256, height: 51},
      wide: {height: 44},
    })),
  ],
  'Search field': [
    {
      sample: 'search-list',
      part: 'label',
      both: {height: 46, borderRadius: '16px', columnGap: 10, paddingLeft: 12},
      wide: {height: 40, borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK_QUIET)),
    },
    {sample: 'search-list', part: 'input', both: {fontSize: 16}, wide: {fontSize: 14.72}},
    {sample: 'search-list', part: 'label svg', both: {width: 18, height: 18}},
    {sample: 'search-folded', both: {height: 52}, wide: {height: 46}},
    {sample: 'search-folded-off', part: '[data-folded]', both: {opacity: '0.5'}},
    {sample: 'search-off', part: '[role=option]', both: {opacity: '0.5'}},
    {sample: 'search-saving', part: '[data-saving]', ...paint('color', INK_QUIET)},
    {sample: 'search-failed', part: '.text-negative', ...paint('color', COLOURS.negative)},
    {
      sample: 'search-loading',
      part: '[role=status] > span:last-child',
      both: {height: 51},
      wide: {height: 44},
    },
    {
      sample: 'search-groups',
      part: '[role=group] > :first-child',
      both: {height: 34.22, fontSize: 13.01},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'search-groups',
      part: 'label button',
      both: {width: 44, height: 44},
      wide: {width: 36, height: 36},
      ...paint('color', INK_QUIET),
    },
  ],
  Fields: [
    {
      sample: 'field',
      part: 'label',
      both: {fontSize: 12.64, height: 18.95},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'field',
      part: 'input',
      both: {height: 46, fontSize: 16},
      wide: {height: 40, fontSize: 14.72},
      ...paint('color', INK),
    },
    {
      sample: 'field-focus',
      part: ':has(> input)',
      both: {borderRadius: '16px', outlineStyle: 'solid', outlineWidth: 2},
      wide: {borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('outlineColor', ACTION)),
    },
    {
      sample: 'field-error',
      part: '[role=alert]',
      ...paint('color', COLOURS.negative),
    },
  ],
  'Fields in forms': [
    {
      sample: 'field-hint',
      part: 'div > div + span + span',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'field-hint-error',
      part: '[role=alert]',
      both: {fontSize: 12.8},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'password',
      part: 'input',
      both: {height: 46, fontSize: 16},
      wide: {height: 40, fontSize: 14.72},
      ...paint('color', INK),
    },
    {
      sample: 'password',
      part: 'button',
      both: {width: 44, height: 44},
      wide: {width: 36, height: 36},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'password-focus',
      part: '[data-field]',
      both: {borderRadius: '16px', outlineStyle: 'solid', outlineWidth: 2},
      wide: {borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('outlineColor', ACTION)),
    },
    {
      sample: 'password-error',
      part: '[role=alert]',
      both: {fontSize: 12.64},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'code',
      part: 'input',
      both: {height: 46, fontSize: 23.2, textAlign: 'center'},
      wide: {height: 40},
      ...paint('color', INK),
    },
    {
      sample: 'copy',
      part: 'input',
      both: {height: 46, fontSize: 16},
      wide: {height: 40, fontSize: 14.72},
    },
    {
      sample: 'copy-copied',
      part: 'button',
      both: {fontSize: 14.8},
      wide: {fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {
      sample: 'copy-refused',
      part: '[role=alert]',
      both: {fontSize: 12.64},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'amount',
      part: 'input + span',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    ...['copy', 'amount', 'code'].map((kind) => ({
      sample: `${kind}-focus`,
      part: '[data-field]',
      both: {borderRadius: '16px', outlineStyle: 'solid', outlineWidth: 2},
      wide: {borderRadius: '12px'},
      ...paint('outlineColor', ACTION),
    })),
    ...['password', 'amount', 'code'].map((kind) => ({
      sample: `${kind}-disabled`,
      part: '[data-field]',
      both: {height: 46, opacity: '0.5'},
      wide: {height: 40},
    })),
    ...['field', 'password', 'amount', 'code'].map((kind) => ({
      sample: `${kind}-busy`,
      part: 'input',
      both: {height: 46, opacity: '1'},
      wide: {height: 40},
      ...paint('color', INK),
    })),
    {
      sample: 'password-action',
      part: 'div > div > button',
      both: {height: 44, fontSize: 14.8},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {
      sample: 'code',
      part: 'button',
      both: {height: 44, fontSize: 14.8},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {
      sample: 'amount-error',
      part: '[role=alert]',
      both: {fontSize: 12.8},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'code-error',
      part: '[role=alert]',
      both: {fontSize: 12.64},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'amounts',
      part: ':scope > div > div',
      both: {columnGap: 9, rowGap: 12, height: 70.95},
      wide: {height: 64.95},
    },
    {
      sample: 'amounts',
      part: ':scope > div > p',
      both: {fontSize: 12.8, height: 17.27},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'amounts-error',
      part: '[role=alert]',
      both: {fontSize: 12.8, height: 17.27},
      ...paint('color', COLOURS.negative),
    },
    {sample: 'amounts-one', part: '[data-field]', both: {width: 170.5}, wide: {width: 277.5}},
  ],
  'Select field': [
    {
      sample: 'select-field',
      part: 'button',
      both: {height: 46, fontFamily: GEIST, fontSize: 16, borderRadius: '16px'},
      wide: {height: 40, fontSize: 14.72, borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK)),
    },
    {sample: 'select-field-empty', part: 'button > span', ...paint('color', INK_QUIET)},
    {sample: 'select-field-saving', part: 'button > span', ...paint('color', INK_QUIET)},
    {
      sample: 'select-field-error',
      part: '[role=alert]',
      both: {fontSize: 12.64},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'select-text-saving',
      part: 'button > span',
      ...paint('color', INK_QUIET),
    },
    {sample: 'select-text-mark', part: 'button > :first-child', both: {width: 28, height: 21}},
    {
      sample: 'select-text',
      part: 'button',
      both: {height: 44, fontFamily: GEIST},
      wide: {height: 34},
      ...paint('color', ACTION),
    },
    {
      sample: 'select-field-focus',
      part: 'button::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '16px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '12px'},
    },
    {
      sample: 'select-field-action',
      part: 'button[data-variant=primary]',
      both: {height: 48, width: 350, paddingLeft: 16, paddingRight: 16},
      wide: {height: 40, width: 107.19, paddingLeft: 24, paddingRight: 24},
    },
    {sample: 'select-field-hover', part: 'svg', ...paint('color', ACTION)},
    {sample: 'select-field-press', part: 'button', ...PRESS},
    {sample: 'select-field-disabled', part: 'button', both: {opacity: '0.5'}},
    {
      sample: 'select-text-shown',
      part: '[role=alert]',
      both: {fontSize: 14.72},
      wide: {fontSize: 14.24},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: SHEET,
      opener: 'select-field',
      part: '[role=separator]',
      both: {borderTopWidth: 1},
      ...paint('borderTopColor', COLOURS.rule),
    },
  ],
  'Choice rows': [
    {
      sample: 'choice-rows',
      part: '[role=radio]',
      both: {fontFamily: GEIST, columnGap: 12},
      ...paint('color', INK),
    },
    {sample: 'choice-rows', part: '[aria-checked=true] svg', ...paint('color', ACTION)},
    {
      sample: 'choice-rows',
      part: '[role=radio] span > span + span',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'choice-rows',
      part: '[role=radio]',
      both: {height: 52.31, fontSize: 15.36},
      wide: {height: 50.88, fontSize: 14.4},
    },
    {sample: 'choice-rows-plain', part: '[role=radio]', both: {height: 51}, wide: {height: 44}},
    {
      sample: 'choice-rows-mark',
      part: '[role=radio] > :first-child',
      both: {width: 32, height: 32},
    },
    {
      sample: 'choice-rows-hover',
      part: '[role=radio]::before',
      ...paint('backgroundColor', ROW_HOVER),
    },
    {
      sample: 'choice-rows-focus',
      part: '[role=radio]::before',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '9px'},
    },
    {
      sample: 'choice-rows-press',
      part: '[role=radio]::before',
      ...paint('backgroundColor', ROW_SELECTED),
    },
    {sample: 'choice-rows-busy', part: '[role=radio]', both: {opacity: '1'}},
    {sample: 'choice-rows-disabled', part: '[role=radio]', both: {opacity: '0.5'}},
    {
      sample: 'choice-rows-error',
      part: '[role=alert]',
      both: {fontSize: 12.64, height: 18.95},
      ...paint('color', COLOURS.negative),
    },
  ],
  'Support banner': [
    {
      sample: 'support-banner',
      part: '[role=status]',
      both: {paddingTop: 16, paddingLeft: 16, columnGap: 12},
    },
    {
      sample: 'support-banner',
      part: 'p',
      both: {fontFamily: GEIST},
      ...paint('color', INK),
    },
    {
      sample: 'support-banner',
      part: 'svg',
      both: {width: 18, height: 18},
      ...paint('color', ATTENTION),
    },
  ],
  'Message in a form': [
    {
      sample: 'form-message',
      part: ':scope > div',
      both: {height: 46.53, fontFamily: GEIST, fontSize: 12.8},
      wide: {height: 32},
    },
    {
      sample: 'form-message-failure',
      part: '[role=alert] > span > span + span > span',
      ...paint('color', COLOURS.negative),
    },
    {sample: 'form-message-warning', part: 'svg', ...paint('color', ATTENTION)},
    {sample: 'form-message-info', part: 'svg', ...paint('color', INK_QUIET)},
    {
      sample: 'form-message-action',
      part: '[role=alert] > span > span + span > span',
      both: {fontSize: 12.8, fontWeight: '500'},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'form-message-action',
      part: 'button',
      both: {height: 44, fontSize: 14.8},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', ACTION),
    },
  ],
  'Failure in a sheet': [
    {
      sample: 'switch-failed',
      part: '[data-gives-way] ~ span:last-child',
      ...paint('color', COLOURS.negative),
    },
    {sample: 'button-failed', both: {height: 48}, wide: {height: 40}},
    {
      sample: 'fails-line',
      opener: 'fails-open',
      part: '[role=alert]',
      both: {fontSize: 14.4},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: '[data-layer="dialog"]',
      opener: 'failed-confirm-open',
      part: '[role=alert]',
      both: {fontSize: 14.4},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: '[data-layer="dialog"]',
      opener: 'failed-confirm-open',
      part: 'button[type=submit]',
      both: {height: 48},
      wide: {height: 40},
      ...paint('backgroundColor', COLOURS.negative),
    },
    {
      sample: '[data-layer="dialog"]',
      opener: 'failed-confirm-open',
      part: 'form > span > button',
      both: {height: 44, fontSize: 14.8},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', ACTION),
    },
  ],
  Switch: [
    {sample: 'switch', both: {paddingTop: 14, paddingBottom: 14, columnGap: 10}},
    {
      sample: 'switch',
      part: '[data-switch-track]',
      both: {width: 44, height: 26, paddingTop: 3},
      ...paint('backgroundColor', INK_QUIET),
    },
    {sample: 'switch-on', part: '[data-switch-track]', ...paint('backgroundColor', ACTION)},
    {
      sample: 'switch',
      part: '[data-switch-track] > span',
      both: {width: 20, height: 20},
      light: {backgroundColor: '#ffffff'},
      dark: {backgroundColor: '#ffffff'},
    },
    {sample: 'switch-press', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {
      sample: 'switch-focus',
      part: '::before',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '11px'},
    },
    {sample: 'switch-disabled', both: {opacity: '0.5'}},
  ],
  Tabs: [
    {
      sample: 'tabs-bone',
      part: ':scope > div',
      both: {height: 50, borderRadius: '16px'},
      wide: {height: 42, borderRadius: '9px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'tabs-wrap',
      part: '[role="tablist"]',
      both: {width: 240, height: 94, borderRadius: '16px'},
      wide: {height: 78, borderRadius: '9px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'tabs',
      part: '[role="tablist"]',
      both: {height: 50, borderRadius: '16px', paddingTop: 3},
      wide: {height: 42, borderRadius: '9px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'tabs',
      part: '[role="tab"][aria-selected="true"]',
      both: {height: 44, fontSize: 13.92, fontWeight: '550', borderRadius: '13px'},
      wide: {height: 36, borderRadius: '9px'},
      ...paint('color', INK),
    },
    {sample: 'tabs', part: '[role="tab"][aria-selected="false"]', ...paint('color', INK_QUIET)},
    {
      sample: 'tabs-alert',
      part: '[role="tab"] svg',
      both: {width: 16, height: 16},
      ...paint('color', COLOURS.attention),
    },
    {
      sample: 'tab-hover',
      both: {scale: 'none'},
      ...paint('color', COLOURS['ink-soft']),
    },
    {
      sample: 'tab-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '13px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '9px'},
    },
    {
      sample: 'panel-focus',
      part: '[role=tabpanel]',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '8px', paddingLeft: 6, marginLeft: -6},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '6px'},
    },
    {sample: 'tab-press', ...PRESS},
  ],
  Notice: [
    {
      sample: '[data-notice=plain]',
      opener: 'notice-open',
      both: {borderRadius: '22px', fontSize: 13.92, fontWeight: '520', paddingLeft: 16},
      wide: {borderRadius: '15px'},
      ...paints(paint('backgroundColor', INK), paint('color', PAPER)),
    },
    {
      sample: '[data-notice=plain]',
      opener: 'notice-plain-open',
      both: {borderRadius: '22px', fontSize: 13.92, paddingLeft: 16, height: 50},
      wide: {borderRadius: '15px', height: 42},
      ...paints(paint('backgroundColor', INK), paint('color', PAPER)),
    },
    {
      sample: '[data-notice=plain]',
      opener: 'notice-detail-open',
      part: 'p + p',
      both: {fontSize: 12.8, lineHeight: 16},
      ...paint('color', {
        light: '#c5c2c3',
        dark: '#4b4a4a',
        lightWide: '#c5c3c4',
        darkWide: '#4e4d4e',
      }),
    },
    ...[
      ['notice-failure-open', 'failure'],
      ['notice-stays-open', 'warning'],
    ].map(([opener, kind]) => ({
      sample: `[data-notice=${kind}]`,
      opener,
      part: 'svg',
      both: {width: 17, height: 17},
      ...paint('color', {
        light: '#ffac75',
        dark: '#98411d',
        lightWide: '#ffac75',
        darkWide: '#98411d',
      }),
    })),
    {
      sample: '[data-notice=waiting]',
      opener: 'notice-waiting-open',
      both: {height: 50},
      wide: {height: 42},
    },
    {
      sample: '[data-notice=waiting]',
      opener: 'notice-waiting-open',
      part: 'svg',
      both: {width: 17, height: 17},
      ...paint('color', PAPER),
    },
    {
      sample: '[data-notice=failure]',
      opener: 'notice-failure-open',
      both: {height: 50},
      wide: {height: 42},
    },
    {
      sample: '[data-notice=plain]',
      opener: 'notice-short-open',
      both: {height: 50},
      wide: {height: 42},
    },
    {
      sample: '[data-notice=plain]',
      opener: 'notice-slow-open',
      presses: 'Undo',
      both: {height: 50},
      wide: {height: 42},
    },
    {
      sample: '[data-notice=plain]',
      opener: 'notice-slow-open',
      presses: 'Undo',
      part: '[aria-busy=true] svg',
      both: {width: 16, height: 16},
      ...paint('color', {
        light: ACTION.dark,
        dark: ACTION.light,
        lightWide: ACTION.dark,
        darkWide: ACTION.light,
      }),
    },
  ],

  'Selection bar': [
    {
      sample: 'bar',
      part: '.selection-bar',
      both: {
        height: 107,
        borderRadius: '26px',
        borderTopWidth: 1,
        paddingTop: 4,
        paddingLeft: 10,
        paddingBottom: 8,
      },
      wide: {
        height: 60,
        borderRadius: '38px',
        paddingTop: 7,
        paddingLeft: 7,
        paddingBottom: 7,
      },
    },
    {
      sample: 'bar',
      part: '[aria-label="Cancel selection"]',
      both: {width: 44, height: 44, marginLeft: -6, marginRight: 6},
      wide: {marginLeft: 0, marginRight: 0},
    },
    {
      sample: 'bar',
      part: '[role=status]',
      both: {fontFamily: GEIST, fontSize: 14.4, fontWeight: '555', lineHeight: 17.71},
      ...paint('color', INK),
    },
    {
      sample: 'bar-action',
      both: {
        height: 44,
        fontFamily: GEIST,
        fontSize: 14.08,
        fontWeight: '520',
        columnGap: 7,
        paddingLeft: 10,
      },
      wide: {paddingLeft: 13},
      ...paint('color', INK),
    },
    {sample: 'bar-action', part: 'svg', both: {width: 19, height: 19}, ...paint('color', ACTION)},
    {sample: 'bar-action', part: '::after', ...paint('backgroundColor', ROW_HOVER)},
    {
      sample: 'bar-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, outlineOffset: -2, borderRadius: '24px'},
      wide: {outlineOffset: -2},
    },
    {
      sample: 'bar',
      part: 'button:nth-of-type(2)',
      both: {height: 44, fontSize: 14.08, fontWeight: '550'},
      ...paint('color', ACTION),
    },
    {sample: 'bar-disabled', ...paint('color', INK_QUIET)},
    {sample: 'bar-unavailable', ...paint('color', INK_QUIET)},
    {
      sample: 'bar-saving',
      part: 'button[aria-label="Cancel selection"]',
      both: {width: 44, height: 44, opacity: '0.5'},
    },
    {
      sample: 'bar-unconfirmed',
      part: '[role=group] > div:last-child > div:last-child > button',
      both: {height: 44, fontSize: 14.08},
      ...paint('color', INK),
    },
    {
      sample: 'bar-offline',
      part: '[role=group] > div:last-child > div:last-child > button',
      both: {height: 44, fontSize: 14.08},
      ...paint('color', INK_QUIET),
    },
    {sample: 'bar-saving', part: '.selection-bar', both: {height: 107}, wide: {height: 60}},
    {
      sample: 'bar-reason',
      part: '[role=group] p',
      both: {height: 44, fontSize: 14.08, columnGap: 7},
      ...paint('color', INK_QUIET),
    },
    {sample: 'bar-reason', part: '.selection-bar', both: {height: 107}, wide: {height: 60}},
  ],
  'Payment calendar': [
    {
      sample: 'payment-calendar',
      part: '[data-day="2026-06-22"]',
      both: {height: 48, borderRadius: '11px', fontFamily: GEIST},
      wide: {height: 87.3},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK)),
    },
    {
      sample: 'payment-calendar',
      part: '[data-day="2026-06-23"]',
      both: {height: 48},
      wide: {height: 87.3},
      ...paints(paint('backgroundColor', TRANSPARENT), paint('color', INK_SOFT)),
    },
    ...['2026-06-15', '2026-07-18'].map((day) => ({
      sample: 'payment-calendar',
      part: `[data-day="${day}"]`,
      both: {height: 48},
      wide: {height: 87.3},
      ...paints(paint('backgroundColor', TRANSPARENT), paint('color', INK_FAINT)),
    })),
    ...['2026-06-22', '2026-07-01'].map((day) => ({
      sample: 'payment-calendar-logos',
      part: `[data-day="${day}"] > [aria-hidden] > :nth-child(2) > :first-child > *`,
      both: {width: 23, height: 23},
    })),
    {
      sample: 'payment-calendar-chosen',
      part: '[data-day="2026-06-22"]',
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {
      sample: 'payment-calendar-focus',
      part: '[data-day="2026-06-22"]',
      both: {outlineStyle: 'solid', outlineWidth: 2, outlineOffset: -2},
      ...paint('outlineColor', ACTION),
    },
    {
      sample: 'payment-calendar-chosen-focus',
      part: '[data-day="2026-06-22"]',
      both: {outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2},
      wide: {outlineOffset: 1},
      ...paint('outlineColor', ACTION),
    },
    {
      sample: 'payment-calendar-lit',
      part: '[data-day="2026-06-22"]',
      ...paint('backgroundColor', DAY_LIT),
    },
    {
      sample: 'payment-calendar-logos',
      part: '[data-day="2026-07-01"] > [aria-hidden] > :nth-child(2) > :last-child',
      both: {height: 23, borderRadius: '3.35544e+07px', fontSize: 10.56},
    },
    {
      sample: 'payment-calendar-waits',
      part: '[data-day="2026-06-15"] > span:last-child > span:first-child',
      wide: {paddingLeft: 8.5, paddingRight: 8.5},
    },
    {
      sample: 'payment-calendar-waits',
      part: '[data-day="2026-06-22"]',
      both: {height: 48},
      wide: {height: 87.3},
      ...paint('backgroundColor', SURFACE),
    },
  ],
  'Facts and settings': [
    {
      sample: 'property-group',
      part: 'h3',
      both: {fontFamily: GEIST, fontSize: 13.01, fontWeight: '480', lineHeight: 18.21},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'property-fact',
      both: {height: 46, columnGap: 8, fontFamily: GEIST},
      wide: {height: 39},
    },
    {
      sample: 'property-fact',
      part: 'dt',
      both: {fontSize: 14.72, fontWeight: '440', lineHeight: 19.87},
      wide: {fontSize: 14.24, lineHeight: 19.22},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'property-fact',
      part: 'dd',
      both: {fontSize: 14.72, fontWeight: '535', textDecorationLine: 'none'},
      wide: {fontSize: 14.24},
      ...paint('color', INK),
    },
    {sample: 'property-editable', both: {height: 46}, wide: {height: 39}},
    {
      sample: 'property-editable',
      part: 'span:last-child',
      both: {fontWeight: '535', textDecorationLine: 'underline'},
      ...paint('color', ACTION),
    },
    {sample: 'property-one-line', both: {height: 46}, wide: {height: 39}},
    {sample: 'property-action', both: {height: 46}, wide: {height: 39}},
    {sample: 'property-field', both: {height: 46}, wide: {height: 39}},
    {sample: 'property-loading', both: {height: 46}, wide: {height: 39}},
    {sample: 'property-hover', part: '::before', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'property-press', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'property-focus', part: '::before', ...FOCUS_INSIDE},
    {
      sample: 'facts',
      part: 'dl',
      both: {rowGap: 12, paddingBottom: 12, fontFamily: GEIST},
    },
    {
      sample: 'facts',
      part: 'dt',
      both: {fontSize: 12.8, fontWeight: '420'},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'facts',
      part: 'dd',
      both: {fontSize: 14.72, fontWeight: '400'},
      wide: {fontSize: 14.24},
      ...paint('color', INK),
    },
    {
      sample: 'fold',
      part: 'button',
      both: {height: 50, borderTopWidth: 1, fontSize: 14.08, fontWeight: '490'},
      ...paint('color', INK_SOFT),
    },
    {
      sample: 'fold-value',
      part: 'button',
      both: {height: 50, borderTopWidth: 1, fontSize: 14.08},
    },
    {
      sample: 'fold-line',
      part: 'p',
      both: {height: 50, borderTopWidth: 1, fontSize: 14.08, fontWeight: '490'},
      ...paint('color', INK_SOFT),
    },
    {sample: 'fold-line-above', part: 'p', both: {height: 50, borderTopWidth: 1}},
    {sample: 'fold-open', part: 'button', both: {height: 50}},
    {sample: 'fold-open', part: 'button > svg', both: {rotate: '90deg'}},
    {
      sample: 'property-field',
      part: '[data-field]',
      both: {height: 44, borderRadius: '16px'},
      wide: {height: 36, borderRadius: '12px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'property-field',
      part: 'input',
      both: {fontSize: 16, textAlign: 'right'},
      wide: {fontSize: 14.72},
      ...paint('color', INK),
    },
    {
      sample: 'row-field-empty',
      part: '[data-field]',
      both: {height: 44, borderRadius: '16px', outlineStyle: 'none', opacity: '1'},
      wide: {height: 36, borderRadius: '12px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'row-field-focus',
      part: '[data-field]',
      both: {
        height: 44,
        borderRadius: '16px',
        outlineStyle: 'solid',
        outlineWidth: 2,
        outlineOffset: -2,
      },
      wide: {height: 36, borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('outlineColor', ACTION)),
    },
    {
      sample: 'row-field-disabled',
      part: '[data-field]',
      both: {height: 44, borderRadius: '16px', outlineStyle: 'none', opacity: '0.5'},
      wide: {height: 36, borderRadius: '12px'},
      ...paint('backgroundColor', SURFACE),
    },
    {sample: 'property-top', both: {paddingTop: 10, paddingBottom: 10}},
    {sample: 'fold-hover', part: 'button::before', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'fold-press', part: 'button::before', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'fold-focus', part: 'button::before', ...FOCUS_INSIDE},
    {sample: 'fold-loading', part: 'div', both: {height: 50, borderTopWidth: 1}},
    {
      sample: 'identity',
      part: 'h3',
      both: {fontFamily: NEWSREADER, fontSize: 24.96, fontWeight: '485', lineHeight: 28.2},
      ...paint('color', INK),
    },
    {
      sample: 'identity',
      part: 'div > span > span > span',
      both: {width: 53, height: 53},
      wide: {width: 42, height: 42},
    },
    {
      sample: 'identity',
      part: 'h3 + p',
      both: {fontSize: 13.44, fontWeight: '450'},
      wide: {fontSize: 12.64},
      ...paint('color', INK_QUIET),
    },
    {sample: 'steady', part: 'button', both: {height: 24}},
  ],
  'Rows that open a page': [
    {sample: 'row-link', both: {height: 64, columnGap: 12}, wide: {height: 51, columnGap: 11}},
    {sample: 'row-link', part: 'svg', ...paint('color', INK_SOFT)},
    {sample: 'row-link', part: '::before', ...paint('backgroundColor', TRANSPARENT)},
    {
      sample: 'row-link',
      part: '[aria-hidden]:last-child svg',
      both: {width: 17, height: 17},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'row-link-attention',
      part: '[aria-hidden]:last-child svg',
      ...paint('color', ATTENTION),
    },
    {
      sample: 'row-link-positive',
      part: '[aria-hidden]:last-child svg',
      ...paint('color', POSITIVE),
    },
    {sample: 'row-link-list', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-awaiting', part: 'a', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'row-link-selected-rest',
      part: '::before',
      ...paint('backgroundColor', ROW_SELECTED),
    },
    {
      sample: 'row-link-selected-hover',
      part: '::before',
      ...paint('backgroundColor', ROW_SELECTED_HOVER),
    },
    {sample: 'row-link-selected-focus', part: '::before', ...FOCUS_INSIDE},
    {
      sample: 'row-link-selected-press',
      part: '::before',
      ...paint('backgroundColor', ROW_SELECTED_PRESS),
    },
    {
      sample: 'row-link-selected-press',
      part: 'span > span:last-child',
      ...paint('color', INK_SOFT),
    },
    {sample: 'row-link-hover', part: '::before', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'row-link-press', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'row-link-focus', part: '::before', ...FOCUS_INSIDE},
    {
      sample: 'row-ruled',
      both: {
        paddingTop: 14,
        paddingBottom: 14,
        borderTopWidth: 1,
        fontSize: 15.04,
        fontWeight: '535',
      },
    },
    {
      sample: 'link-inline',
      both: {textDecorationLine: 'underline'},
      ...paint('color', ACTION),
    },
    {
      sample: 'link-inline-note',
      both: {textDecorationLine: 'none'},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'link-inline-address',
      both: {textDecorationLine: 'underline'},
      ...paint('color', ACTION),
    },
    {
      sample: 'link-button',
      both: {height: 48, borderRadius: '999px'},
      wide: {height: 40, borderRadius: '8px'},
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {sample: 'link-button-content', both: {paddingLeft: 24, paddingRight: 24}},
    {sample: 'link-button-hover', both: {filter: 'brightness(0.93)'}},
    {
      sample: 'link-button-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
    {sample: 'link-button-press', ...PRESS},
    {sample: 'link-inline-hover', ...paint('textDecorationColor', ACTION)},
    {sample: 'link-inline-focus', ...FOCUS_INSIDE},
    {sample: 'link-inline-press', ...paint('backgroundColor', TINT)},
  ],
  Tasks: [
    {sample: 'task-neutral', part: 'div', both: {height: 64}, wide: {height: 51}},
    {sample: 'task-urgent', part: '[aria-hidden]', ...paint('color', ATTENTION)},
    {
      sample: 'task-filled',
      part: 'button',
      both: {height: 48, paddingLeft: 24, paddingRight: 24},
      wide: {height: 40},
      ...paint('backgroundColor', ACTION),
    },
    {sample: 'task-wrapped', part: '[aria-hidden] + div', both: {rowGap: 6}},
    {sample: 'task-neutral', part: '[aria-hidden]', ...paint('color', INK_SOFT)},
  ],
  'Rows with a switch': [
    {sample: 'switch-row', both: {paddingTop: 14, paddingBottom: 0, columnGap: 10}},
    {sample: 'switch-loading', part: '[data-switch-bone]', both: {width: 44, height: 26}},
    {sample: 'switch-saving', both: {opacity: '0.5'}},
  ],
  'Failed loads': [
    {
      sample: 'failed-line',
      part: 'div',
      both: {fontFamily: GEIST, fontSize: 12.8, fontWeight: '420', paddingTop: 14},
      ...paint('color', INK_SOFT),
    },
    {
      sample: 'failed-line',
      part: 'button',
      both: {height: 22, marginLeft: -6},
      ...paint('color', ACTION),
    },
    {
      sample: 'failed-section',
      part: '[role=alert] > :first-child',
      both: {fontFamily: GEIST, fontSize: 14.4},
      ...paint('color', INK),
    },
    {
      sample: 'failed-section',
      part: '[role=alert] > :last-child',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    {sample: 'failed-page', part: 'svg', both: {width: 24, height: 24}, ...paint('color', ACTION)},
    {sample: 'failed-page', part: 'h2', both: {fontSize: 22.24}, ...paint('color', INK)},
  ],
  'Preview row': [
    {sample: 'preview-row', part: 'div', both: {height: 56, columnGap: 10}},
    {sample: 'preview-row', part: '[aria-hidden]', both: {width: 33, height: 33}},
    {
      sample: 'preview-row',
      part: 'span:last-child',
      both: {fontSize: 12.8, fontWeight: '420', lineHeight: 17.28},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'preview-row',
      part: 'div > span:last-child',
      both: {fontSize: 14.4, fontWeight: '535', lineHeight: 17.71},
      wide: {fontSize: 13.44, lineHeight: 16.53},
      ...paint('color', INK),
    },
  ],

  'Side panel': [
    {
      sample: SHEET,
      opener: 'panel-row-shop',
      part: 'h2',
      both: {fontSize: 17.44, fontWeight: '580'},
      wide: {fontSize: 15.36},
      ...paint('color', INK),
    },
    {
      sample: SHEET,
      opener: 'panel-row-shop',
      part: 'header > button:last-child',
      both: {width: 36, height: 36},
      wide: {borderRadius: '8px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'panel-undo',
      opener: 'panel-row-shop',
      both: {height: 44, fontSize: 14.8, fontWeight: '535'},
      wide: {height: 36, fontSize: 13.44, fontWeight: '530'},
      ...paint('color', ACTION),
    },
  ],
  Dialog: [
    {
      sample: '[data-layer="dialog"]',
      opener: 'dialog-open',
      both: {borderRadius: '28px 28px 0px 0px', paddingTop: 24, width: 390},
      wide: {borderRadius: '20px', paddingLeft: 24, width: 400},
      ...paint('backgroundColor', PAPER),
    },
    {
      sample: '[data-layer="dialog"]',
      opener: 'dialog-open',
      part: 'h2',
      both: {fontFamily: GEIST, fontSize: 17.44, fontWeight: '580'},
      wide: {fontSize: 16.64},
      ...paint('color', INK),
    },
    {
      sample: '[data-layer="dialog"]',
      opener: 'dialog-open',
      part: 'button:last-child',
      both: {height: 48},
      wide: {height: 40},
      ...paints(paint('backgroundColor', COLOURS.negative), paint('color', PAPER)),
    },
  ],
  Select: [
    {
      sample: 'select',
      part: 'button',
      both: {height: 44, fontFamily: GEIST},
      wide: {height: 36},
      ...paints(
        paint('backgroundColor', {
          ...SURFACE,
          lightWide: PAPER.lightWide,
          darkWide: PAPER.darkWide,
        }),
        paint('color', INK),
      ),
    },
    {
      sample: SHEET,
      opener: 'select',
      part: '[data-option]:is([aria-pressed="true"], [aria-checked="true"])',
      both: {height: 53},
      wide: {height: 42},
      ...paint('color', ACTION),
    },
  ],
  Checkbox: [
    {
      sample: 'checkbox',
      both: {height: 51, fontSize: 15.36, fontWeight: '490', columnGap: 12},
      wide: {height: 44, fontSize: 14.4},
    },
    {
      sample: 'checkbox',
      part: '[data-tick]',
      both: {width: 19, height: 19, borderRadius: '6px'},
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {sample: 'checkbox-off', part: '[data-tick]', ...paint('backgroundColor', TRANSPARENT)},
    {sample: 'checkbox-hover', part: '::before', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'checkbox-press', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {
      sample: 'checkbox-focus',
      part: '::before',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '9px'},
    },
    {sample: 'checkbox-disabled', both: {opacity: '0.5'}},
  ],
  'Date field': [
    {sample: 'date', part: 'label', both: {fontSize: 12.64}, ...paint('color', INK_QUIET)},
    {
      sample: 'date',
      part: 'input',
      both: {height: 46, fontSize: 16},
      wide: {height: 40, fontSize: 14.72},
      ...paint('color', INK),
    },
    {
      sample: 'date',
      part: ':has(> input)',
      both: {borderRadius: '16px'},
      wide: {borderRadius: '12px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'date-focus',
      part: ':has(> input)',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '16px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '12px'},
    },
    {sample: 'date-disabled', part: ':has(> input)', both: {opacity: '0.5'}},
  ],
  'Standalone search field': [
    {
      sample: 'search',
      part: 'label',
      both: {height: 46, borderRadius: '16px', columnGap: 10, paddingLeft: 12},
      wide: {height: 40, borderRadius: '12px'},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK_QUIET)),
    },
    {
      sample: 'search-none',
      part: '[data-no-matches]',
      both: {fontSize: 14.4, paddingTop: 16},
      ...paint('color', INK_QUIET),
    },
    {
      sample: 'search-focus',
      part: 'label',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '16px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '12px'},
    },
    {sample: 'search-disabled', part: 'label', both: {opacity: '0.5'}},
  ],
  'Date range': [
    {sample: 'date-range', part: ':scope > div', both: {rowGap: 12}},
    {
      sample: 'date-range',
      part: ':scope > div > div:last-child > div',
      both: {columnGap: 9, rowGap: 12},
    },
    {sample: 'date-range-wrong', part: ':scope > div > div:last-child', both: {rowGap: 12}},
    {
      sample: 'date-range-wrong',
      part: '[role=alert]',
      both: {fontSize: 12.8},
      ...paint('color', COLOURS.negative),
    },
    {
      sample: 'date-range',
      part: '[aria-pressed="true"] > span',
      ...paint('color', ACTION),
    },
    {
      sample: 'date-range',
      part: ':scope > div > div:first-child > button',
      both: {height: 51},
      wide: {height: 44},
    },
    {
      sample: 'date-range-custom',
      part: ':scope > div > div:first-child > button:nth-child(2) > span',
      ...paint('color', INK),
    },
  ],
  Tooltip: [
    {
      sample: '[data-layer="tooltip"]',
      opener: 'tooltip-open',
      opensOnHover: true,
      both: {fontSize: 12.8, paddingTop: 6, paddingLeft: 10, borderRadius: '8px'},
      wide: {borderRadius: '6px'},
      ...paints(paint('backgroundColor', INK), paint('color', PAPER)),
    },
  ],
  'Negative button': [
    {
      sample: 'negative',
      both: {height: 48, fontWeight: '610'},
      wide: {height: 40},
      ...paints(paint('backgroundColor', COLOURS.negative), paint('color', PAPER)),
    },
    {sample: 'negative-hover', both: {filter: 'brightness(0.93)'}},
    {sample: 'negative-press', ...PRESS, wide: {opacity: '0.85'}},
    {sample: 'negative-disabled', both: {opacity: '0.5'}},
    {
      sample: 'negative-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
    {
      sample: 'negative-focus-outside',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
  ],
  'List rows and group headings': [
    {sample: 'group-heading', both: {height: 46}, wide: {height: 42}},
    {
      sample: 'group-heading',
      part: '[role=heading], h2, h3',
      both: {fontFamily: NEWSREADER, fontSize: 22.24, fontWeight: '500', lineHeight: 24.46},
      wide: {fontSize: 20.32, lineHeight: 22.35},
      ...paint('color', INK),
    },
    {sample: 'group-heading-icon', both: {height: 46}, wide: {height: 42}},
    {
      sample: 'group-heading-icon',
      part: 'h2',
      both: {fontFamily: NEWSREADER, fontSize: 22.24},
      wide: {fontSize: 20.32},
      ...paint('color', COLOURS.attention),
    },
    {
      sample: 'group-heading-icon',
      part: 'svg',
      both: {width: 17.79, height: 17.79, strokeWidth: 1.85},
      wide: {width: 16.26, height: 16.26},
    },
    {sample: 'group-heading-action', both: {height: 46}, wide: {height: 42}},
    {sample: 'row-dated', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'row-dated',
      part: ':scope > span:first-child',
      both: {width: 44.09, fontSize: 12.08, fontWeight: '430'},
      ...paint('color', INK_QUIET),
    },
    {sample: 'row-second', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'row-second',
      part: ':scope > span:last-child > span:last-child',
      both: {fontSize: 12.8, fontWeight: '420'},
      ...paint('color', INK_QUIET),
    },
    {sample: 'row-second-long', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-cells', both: {height: 64, columnGap: 12}, wide: {height: 51, columnGap: 11}},
    {sample: 'row-picked', part: '::before', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'row-line', part: ':scope > div', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-line-detail', part: ':scope > div', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-line-large', part: ':scope > div', both: {height: 64}, wide: {height: 56}},
    {
      sample: 'row-line-detail',
      part: '.text-detail',
      both: {fontSize: 12.8},
      ...paint('color', INK_QUIET),
    },
    {sample: 'page-columns', part: ':scope > div', both: {paddingTop: 0}, wide: {paddingTop: 36}},
    {sample: 'page-columns', part: ':scope > div > div', wide: {columnGap: 38.4}},
    {
      sample: 'page-columns',
      part: ':scope > div > div > :last-child',
      wide: {height: 154.4},
    },
    {
      sample: 'page-title-row',
      part: 'header',
      both: {position: 'sticky', borderBottomWidth: 1},
      ...paint('borderBottomColor', TRANSPARENT),
    },
    {
      sample: 'page-title-row-stuck',
      part: 'header',
      both: {borderBottomWidth: 1},
      ...paint('borderBottomColor', RULE),
    },
    {
      sample: 'page-phone-row',
      part: ':has(> [data-phone-row])',
      both: {paddingTop: 0, paddingLeft: 20.01},
      wide: {height: 0, paddingTop: 0, paddingLeft: 64},
    },
    {sample: 'row-pending', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-pending', part: '[data-pending] > :last-child', ...paint('color', INK_QUIET)},
    {sample: 'row-pending-long', both: {height: 64}, wide: {height: 51}},
    ...['initials', 'logo', 'unnamed'].map((state) => ({
      sample: `bank-mark-${state}`,
      part: ':scope > span',
      both: {width: 31, height: 31},
    })),
    {
      sample: 'bank-mark-initials',
      part: ':scope > span',
      both: {fontSize: 12.8},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK_SOFT)),
    },
    {
      sample: 'bank-mark-logo',
      part: ':scope > span',
      ...paint('backgroundColor', COLOURS['bank-mark-plate']),
    },
    {
      sample: 'bank-mark-logo',
      part: 'img',
      both: {width: 31, height: 31, paddingLeft: 5, paddingTop: 5},
    },
    {sample: 'group-heading-wrapped', both: {height: 46.02}, wide: {height: 43.69}},
    {sample: 'row-cells-long', both: {height: 64}, wide: {height: 51}},
    {sample: 'row-cells-long', part: '[data-sample=row-account-long]', wide: {height: 33.59}},
  ],
  'Filter chip and filter button': [
    {
      sample: 'chip',
      both: {height: 40, borderRadius: '22px', fontSize: 13.12, fontWeight: '520'},
      ...paints(paint('backgroundColor', COLOURS.tint), paint('color', ACTION)),
    },
    {sample: 'chip', part: 'button', both: {paddingLeft: 14, paddingTop: 6}},
    {
      sample: 'chip-focus',
      part: 'button:first-child::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '22px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '22px'},
    },
    {
      sample: 'chip-focus',
      part: 'button:last-child::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '22px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '22px'},
    },
    {
      sample: 'field-button-focus',
      part: '::after',
      ...FOCUS_INSIDE,
      both: {...FOCUS_INSIDE.both, borderRadius: '16px'},
      wide: {...FOCUS_INSIDE.wide, borderRadius: '12px'},
    },
    {
      sample: 'field-button',
      both: {width: 46, height: 46, borderRadius: '16px'},
      wide: {width: 99.03, height: 40, borderRadius: '12px', paddingLeft: 16},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK)),
    },
    {
      sample: 'field-button-active',
      both: {width: 46, height: 46},
      wide: {width: 115.91, height: 40},
      ...paints(paint('backgroundColor', COLOURS.tint), paint('color', ACTION)),
    },
  ],
  'List end': [
    {sample: 'list-end', both: {height: 37.27}},
    {
      sample: 'list-end-failed',
      part: 'button',
      both: {height: 44, fontSize: 14.8},
      wide: {height: 34, fontSize: 13.84},
      ...paint('color', ACTION),
    },
  ],
  'Page of steps': [
    {
      sample: 'step-page',
      opener: 'step-page-open',
      part: 'header',
      both: {height: 58},
      wide: {width: 1056, height: 75},
    },
    {
      sample: 'step-page',
      opener: 'step-page-open',
      part: 'h1',
      both: {fontSize: 36.27},
      wide: {fontSize: 45.76},
      ...paint('color', INK),
    },
    {
      sample: 'step-page',
      opener: 'step-page-roomy-open',
      part: '.step-lead > :last-child',
      both: {height: 185.8},
      wide: {height: 226.48},
    },
    {
      sample: 'step-page',
      opener: 'step-page-holds-foot-open',
      part: '.step-holds-foot > .step-foot',
      both: {width: 350, height: 110.27},
      wide: {width: 438.66, height: 104.27},
    },
    {
      sample: 'step-page',
      opener: 'step-page-holds-foot-open',
      part: '.step-holds-foot > .step-body',
      both: {width: 350},
      wide: {width: 514.95},
    },
  ],
  Ribbon: [
    {sample: 'ribbon-weave', part: 'svg', wide: {height: 74}},
    {sample: 'ribbon-edge', part: 'svg', both: {}},
  ],
  'Ways to start': [
    {sample: 'row-way', part: 'button', both: {height: 78, columnGap: 14}},
    {sample: 'row-way', part: 'button > span', both: {width: 44, height: 44}},
  ],
};

export const ROW_FILL = {left: -6, right: -6, top: 0, bottom: 0, corner: '11px'};

export const RING_TRACES_FILL: [fill: string, ring: string][] = [
  ['row-hover', 'row-focus'],
  ['row-press', 'row-focus'],
  ['icon-hover', 'icon-focus'],
  ['icon-link-hover', 'icon-link-focus'],
  ['primary', 'primary-focus'],
  ['soft', 'soft-focus'],
  ['property-hover', 'property-focus'],
  ['row-link-hover', 'row-link-focus'],
  ['row-link-selected-hover', 'row-link-selected-focus'],
  ['link-button', 'link-button-focus'],
];

export type Placed = [left: number, top: number, width: number, height: number];

const narrowRow = (width: number, amount: number, date: number): Record<string, Placed> => ({
  row: [0, 0, width, 64],
  mark: [0, 13, 39, 39],
  title: [47, 14, width - amount - 55, 18],
  amount: [width - amount, 13, amount, 19],
  date: [47, 36, date, 15],
  detail: [53 + date, 35, width - 53 - date, 16],
});

export const NARROW_ROW = {
  'row-dated': {250: narrowRow(218, 59, 44), 300: narrowRow(268, 59, 44)},
  'row-dated-long': {
    250: {
      ...narrowRow(218, 113, 76),
      title: [47, 4, 171, 18],
      amount: [105, 22, 113, 19],
      date: [47, 45, 76, 15],
      detail: [129, 44, 89, 16],
    },
    300: narrowRow(268, 113, 76),
  },
  'row-second-long': {
    250: {
      row: [0, 0, 218, 80],
      mark: [0, 20, 39, 39],
      title: [47, 4, 171, 18],
      amount: [106, 22, 112, 19],
      second: [47, 41, 171, 16],
      date: [47, 60, 76, 15],
      detail: [129, 59, 89, 16],
    },
    300: {
      row: [0, 0, 268, 64],
      mark: [0, 13, 39, 39],
      title: [47, 6, 101, 18],
      amount: [156, 5, 112, 19],
      second: [47, 24, 221, 16],
      date: [47, 44, 76, 15],
      detail: [129, 43, 139, 16],
    },
  },
};
