/**
 * What the catalogue page must draw, read from the approved design at a 390px phone and a 1280px desktop. A deliberate
 * design change updates the value in `src/index.css`, the component and the line here together.
 *
 * `phone` holds for both widths unless `wide` changes it. Colours are per theme, with `wide` changes on desktop.
 * Lengths are CSS pixels.
 */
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
  borderTopWidth: number;
  outlineStyle: string;
  outlineWidth: number;
  outlineOffset: number;
  opacity: string;
  scale: string;
  filter: string;
  textDecorationLine: string;
}>;

export type Painted = Partial<{
  color: string;
  backgroundColor: string;
  borderTopColor: string;
  outlineColor: string;
}>;

export type Expectation = {
  /** The `data-sample` it is drawn in. */
  sample: string;
  /** A part inside it, when the sample's own box isn't the one measured. */
  part?: string;
  phone?: Measured;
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
    phone: {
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
    phone: {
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
    phone: {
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
    phone: {
      fontFamily: NEWSREADER,
      fontSize: 22.24,
      fontWeight: '500',
      lineHeight: 24.46,
      letterSpacing: -0.89,
    },
  },
  {
    sample: 'text-copy',
    phone: {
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
    phone: {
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
    phone: {
      fontFamily: GEIST,
      fontSize: 12.8,
      fontWeight: '420',
      lineHeight: 17.28,
      letterSpacing: -0.128,
    },
  },
  {
    sample: 'text-amount',
    phone: {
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
    phone: {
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
    phone: {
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
    phone: {
      fontFamily: GEIST,
      fontSize: 15.04,
      fontWeight: '610',
      lineHeight: 21.81,
      letterSpacing: -0.301,
    },
  },
];

const FOCUS = {
  phone: {outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2},
  ...paint('outlineColor', ACTION),
};

export const COMPONENTS: Record<string, Expectation[]> = {
  'Primary button': [
    {
      sample: 'primary',
      phone: {height: 48, borderRadius: '999px', columnGap: 10, fontFamily: GEIST, fontSize: 15.04},
      wide: {height: 40, borderRadius: '8px'},
      ...paints(paint('backgroundColor', ACTION), paint('color', PAPER)),
    },
    {sample: 'primary-hover', phone: {filter: 'brightness(0.93)'}},
    {sample: 'primary-press', phone: {scale: '0.97'}},
    {sample: 'primary-disabled', phone: {opacity: '0.5'}},
    {sample: 'primary-focus', ...FOCUS},
    {sample: 'primary-busy', part: 'svg', phone: {width: 18, height: 18}},
  ],
  'Soft button': [
    {
      sample: 'soft',
      phone: {height: 44, borderRadius: '999px', paddingLeft: 13, columnGap: 6, borderTopWidth: 0},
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
    {sample: 'soft-focus', ...FOCUS},
  ],
  'Text button': [
    {
      sample: 'text',
      phone: {height: 44, columnGap: 4, fontSize: 14.8, textDecorationLine: 'none'},
      wide: {height: 34, columnGap: 6, fontSize: 13.84},
      ...paint('color', ACTION),
    },
    {sample: 'text-hover', phone: {textDecorationLine: 'underline'}},
    {sample: 'text-disabled', ...paint('color', INK_QUIET)},
    {sample: 'text-focus', ...FOCUS},
  ],
  'Icon button': [
    {
      sample: 'icon',
      phone: {width: 40, height: 40},
      wide: {width: 34, height: 34, borderRadius: '8px'},
      ...paints(paint('backgroundColor', SURFACE), paint('color', INK)),
    },
    {sample: 'icon', part: 'svg', phone: {width: 21, height: 21}, wide: {width: 18, height: 18}},
    {sample: 'icon-hover', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'icon-focus', ...FOCUS},
  ],
  Badge: [
    {
      sample: 'badge',
      phone: {height: 24.16, paddingLeft: 8, fontSize: 13.44, borderRadius: '3.35544e+07px'},
      ...paints(paint('backgroundColor', COLOURS.tint), paint('color', ACTION)),
    },
    {
      sample: 'badge-neutral',
      ...paints(paint('backgroundColor', SURFACE), paint('color', COLOURS['ink-soft'])),
    },
  ],
  Card: [
    {
      sample: 'card',
      phone: {borderRadius: '14px', paddingLeft: 16, paddingTop: 8},
      wide: {borderRadius: '8px'},
      ...paint('backgroundColor', SURFACE),
    },
    {
      sample: 'card',
      part: 'h3',
      phone: {fontSize: 15.36},
      wide: {fontSize: 13.76},
      ...paint('color', INK),
    },
    {sample: 'card', part: 'p', phone: {fontSize: 12.8}, ...paint('color', INK_QUIET)},
  ],
  Row: [
    {
      sample: 'row',
      phone: {height: 64, borderRadius: '11px', columnGap: 12, fontSize: 15.36},
      wide: {height: 51, columnGap: 11, fontSize: 13.76},
      ...paints(paint('color', INK), {
        light: {backgroundColor: 'transparent'},
        dark: {backgroundColor: 'transparent'},
        lightWide: {backgroundColor: 'transparent'},
        darkWide: {backgroundColor: 'transparent'},
      }),
    },
    {
      sample: 'row',
      part: '[aria-hidden]',
      phone: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      ...paint('backgroundColor', SURFACE),
    },
    {sample: 'row', part: '[aria-hidden] svg', phone: {width: 19.89}, wide: {width: 16.32}},
    {
      sample: 'row',
      part: ':scope > span:last-child',
      phone: {fontSize: 15.36, fontWeight: '555'},
      wide: {fontSize: 13.76},
      ...paint('color', INK),
    },
    {sample: 'row-hover', ...paint('backgroundColor', ROW_HOVER)},
    {sample: 'row-focus', ...FOCUS},
    {sample: 'row-press', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'row-selected', ...paint('backgroundColor', ROW_SELECTED)},
    {sample: 'row-selected-hover', ...paint('backgroundColor', COLOURS['row-selected-hover'])},
    {sample: 'row-incoming', part: ':scope > span:last-child', ...paint('color', COLOURS.positive)},
    {sample: 'row-long', phone: {height: 64}, wide: {height: 51}},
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
      phone: {height: 65.13, fontFamily: NEWSREADER, fontSize: 56.16, paddingTop: 6.74},
      wide: {height: 71.44, fontSize: 61.6, paddingTop: 7.39},
      ...paint('color', INK),
    },
    {
      sample: 'total',
      part: ':scope > span > span',
      phone: {fontSize: 38.19},
      wide: {fontSize: 41.89},
    },
    {
      sample: 'section-heading',
      part: 'h2',
      phone: {height: 30.3, fontSize: 22.8, paddingTop: 4.1},
      wide: {height: 32.97, fontSize: 24.8, paddingTop: 4.46},
      ...paint('color', INK),
    },
  ],
  Loading: [
    {sample: 'bones', part: '[data-bone-row]', phone: {height: 64}, wide: {height: 51}},
    {
      sample: 'bones',
      part: '[data-bone-row] > span > span:first-child',
      phone: {width: 39, height: 39},
      wide: {width: 32, height: 32},
      ...paint('backgroundColor', COLOURS.bone),
    },
  ],
  'Empty state': [
    {sample: 'empty', part: ':scope > div', phone: {paddingTop: 56, paddingBottom: 24}},
    {sample: 'empty', part: 'svg', phone: {width: 24, height: 24}, ...paint('color', ACTION)},
    {sample: 'empty', part: 'h2', phone: {height: 27.11, fontSize: 22.24}, ...paint('color', INK)},
    {
      sample: 'empty',
      part: 'p',
      phone: {height: 21.61, fontSize: 14.4},
      ...paint('color', INK_QUIET),
    },
  ],
};
