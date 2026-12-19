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
  paddingTop: number;
  paddingLeft: number;
  paddingBottom: number;
  marginRight: number;
  backgroundSize: string;
  borderTopWidth: number;
  outlineStyle: string;
  outlineWidth: number;
  outlineOffset: number;
  opacity: string;
  scale: string;
  filter: string;
  justifyItems: string;
  position: string;
  textDecorationLine: string;
}>;

export type Painted = Partial<{
  color: string;
  backgroundColor: string;
  borderTopColor: string;
  outlineColor: string;
}>;

export type Expectation = {
  sample: string;
  part?: string;
  both?: Measured;
  wide?: Measured;
  light?: Painted;
  dark?: Painted;
  lightWide?: Painted;
  darkWide?: Painted;
};

const GEIST = 'Geist Variable';
const NEWSREADER = 'Newsreader Variable';

const INK = {light: '#211b1f', dark: '#faf7f6', lightWide: '#221c1f', darkWide: '#faf6f7'};
const INK_QUIET = {light: '#6c6167', dark: '#b9adb4', lightWide: '#70646a', darkWide: '#b3a9b0'};
const ACTION = {light: '#98335a', dark: '#ffa7be', lightWide: '#97305a', darkWide: '#ffa7be'};
const PAPER = {light: '#fffdfc', dark: '#0d0c0d', lightWide: '#fffefe', darkWide: '#121113'};
const SURFACE = {light: '#f4f0f2', dark: '#211f21', lightWide: '#f4f1f2', darkWide: '#242225'};
const ROW_HOVER = {light: '#f6f4f3', dark: '#161516', lightWide: '#f6f5f5', darkWide: '#1b1a1c'};
const ROW_SELECTED = {light: '#f6e8ed', dark: '#241b20', lightWide: '#f7ecf0', darkWide: '#281e24'};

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
  paper: PAPER,
  surface: SURFACE,
  rule: {light: '#ebe3e6', dark: '#302c2e', lightWide: '#ebe6e8', darkWide: '#302e31'},
  action: ACTION,
  'on-action': PAPER,
  tint: {light: '#f6e8ed', dark: '#3c2b32', lightWide: '#f7ecf0', darkWide: '#35252c'},
  'row-hover': ROW_HOVER,
  'row-selected': ROW_SELECTED,
  'row-selected-hover': {
    light: '#ede0e5',
    dark: '#2d2429',
    lightWide: '#eee4e8',
    darkWide: '#30272c',
  },
  'row-selected-press': {
    light: '#e5d8dd',
    dark: '#352d31',
    lightWide: '#e6dbdf',
    darkWide: '#392f35',
  },
  bone: {light: '#eae7e7', dark: '#252324', lightWide: '#ebe8e9', darkWide: '#292629'},
  spending: {light: '#c13360', dark: '#ff93ad', lightWide: '#c13360', darkWide: '#ff93ad'},
  usual: {light: '#887782', dark: '#a1919c', lightWide: '#887782', darkWide: '#978891'},
  grid: {light: '#e7dde1', dark: '#383136', lightWide: '#e7dde1', darkWide: '#393639'},
  positive: {light: '#026956', dark: '#77d9bd', lightWide: '#026956', darkWide: '#77d9bd'},
  negative: {light: '#98411d', dark: '#ffac75', lightWide: '#98411d', darkWide: '#ffac75'},
};

export const TEXT_STYLES: Expectation[] = [
  {
    sample: 'text-total',
    both: {
      fontFamily: NEWSREADER,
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
];

const FOCUS = {
  both: {outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2},
  wide: {outlineOffset: 1},
  ...paint('outlineColor', ACTION),
};
const OWN_CORNER = {both: {borderRadius: '999px'}, wide: {borderRadius: '8px'}};
const PRESS = {both: {scale: '0.97', opacity: '1'}, wide: {scale: '1', opacity: '0.8'}};

export const COMPONENTS: Record<string, Expectation[]> = {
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
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
    },
    {sample: 'soft-press', ...PRESS},
    {
      sample: 'soft-busy',
      part: 'svg',
      both: {width: 14, height: 14},
      wide: {width: 15, height: 15},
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
    {
      sample: 'text-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, borderRadius: '8px'},
      wide: {...FOCUS.wide, borderRadius: '6px'},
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
    {sample: 'text-busy-label', part: ':scope > span > span:nth-child(2)', both: {opacity: '1'}},
  ],
  'Icon button': [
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
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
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
      ...FOCUS,
      both: {...FOCUS.both, ...OWN_CORNER.both},
      wide: {...FOCUS.wide, ...OWN_CORNER.wide},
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
      both: {height: 58, borderRadius: '48px', borderTopWidth: 1, paddingTop: 4},
      wide: {height: 74, borderRadius: '0px', borderTopWidth: 0, paddingTop: 0, columnGap: 26.88},
    },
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
    {sample: 'nav-focus', part: '::after', ...FOCUS},
    {sample: 'nav-press', ...PRESS},
    {
      sample: 'profile-focus',
      part: '::after',
      ...FOCUS,
      both: {...FOCUS.both, borderRadius: '3.35544e+07px'},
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
    {sample: 'row-focus', part: '::before', ...FOCUS, both: {...FOCUS.both, borderRadius: '11px'}},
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
      sample: 'mark-tone',
      light: {backgroundColor: '#e1ebe8', color: '#0b5246'},
      dark: {backgroundColor: '#1a2522', color: '#9ee2ce'},
      lightWide: {backgroundColor: '#e1ecea', color: '#0c5246'},
      darkWide: {backgroundColor: '#1e2927', color: '#9ee2ce'},
    },
  ],
  'Totals and headings': [
    {
      sample: 'total',
      part: ':scope > span',
      both: {height: 65.13, fontFamily: NEWSREADER, fontSize: 56.16, paddingTop: 6.74},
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
      sample: 'section-heading',
      part: 'h2',
      both: {height: 30.3, fontSize: 22.8, paddingTop: 4.1},
      wide: {height: 32.97, fontSize: 24.8, paddingTop: 4.46},
      ...paint('color', INK),
    },
    {sample: 'section-heading', part: 'h2 + span', both: {marginRight: -3}},
  ],
  Loading: [
    {sample: 'bones', part: '[data-bone-row]', both: {height: 64}, wide: {height: 51}},
    {
      sample: 'bones',
      part: '[data-bone-row] > span',
      both: {height: 42, backgroundSize: '38px 38px, 32% 13px, 44% 9px, 17% 13px'},
    },
    {
      sample: 'bones',
      part: '[data-bone-row]:nth-child(2) > span',
      both: {backgroundSize: '38px 38px, 22% 13px, 44% 9px, 17% 13px'},
    },
  ],
  'Empty state': [
    {sample: 'empty', part: ':scope > div', both: {paddingTop: 56, paddingBottom: 24}},
    {sample: 'empty', part: 'svg', both: {width: 24, height: 24}, ...paint('color', ACTION)},
    {sample: 'empty', part: 'h2', both: {height: 27.11, fontSize: 22.24}, ...paint('color', INK)},
    {
      sample: 'empty',
      part: 'p',
      both: {height: 21.61, fontSize: 14.4},
      ...paint('color', INK_QUIET),
    },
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
];
