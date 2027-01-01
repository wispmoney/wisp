import {expect, test} from 'vitest';

import {COMPONENTS, type Expectation, TEXT_STYLES} from '../catalogue/expected';
import {type Exceptions, missingSamples, sourcesOfToday} from '../utils/part-samples';

const EXCEPTIONS = {
  unseen: {
    'places a part or finds it': [
      'className',
      'iconClassName',
      'viewportClassName',
      'id',
      'data-testid',
    ],
    'only where the keyboard goes': [
      'tabIndex',
      'returnTo',
      'startsInSearch',
      'TextField refused',
      'CodeField refused',
      'PasswordField refused',
      'AmountField refused',
    ],
    'only what typing and Enter find': ['fromWordStart', 'enterTakesOnlyMatch'],
    'only hands out the element': ['ref', 'titleRef', 'amountRef', 'cancelRef', 'closeRef'],
    'only tells the screen what happened': ['onClosed', 'onLight', 'onOpenChange', 'onQueryChange'],
    'only decides whether it opens': ['addsTo'],
    'only read aloud': ['announced', 'spoken', 'titleAs'],
    'only the room an amount is fitted to': ['longest'],
    'only while the page waits for its data': ['stands'],
    'only where the next step is scrolled to': ['placesItself', 'stepId', 'topBefore'],
    'only for a copy nobody sees': ['Switch still'],
    'only how far a finger closes it': ['dragCloses'],
    'only where a row leads': ['RowLink search', 'RowLink onClick'],
    'only whether it moves when the browser goes back itself': ['isInAddress'],
  },
  notAsked: {
    'draws nothing: tells the headings below it where to stop': ['GroupTop'],
    'draws nothing: tells an explanation which layer it is in': ['IntroPlaceContext'],
    'draws nothing: tells a layer when it may open': ['ClosedFirst'],
    'an amount inside a sentence: Figure is shown in every size': ['MoneyWords'],
    'the picture inside Wordmark, which is shown': ['WordmarkPicture'],
    'the row of day names inside PaymentCalendar, which is shown': ['WeekDays'],
    "the ribbon's place inside StepPage, which is shown": ['RibbonPlace'],
    'only measures how a title fits its line': ['LineFitCopy'],
    'only keeps the room of the longest label': ['WidestLabel'],
    'measured once a button on the page raises or shows it': ['Notices', 'Tooltip'],
  },
  shownBy: {
    Button: ['IconInLine'],
    RowBones: ['RowShape', 'BoneGrid'],
    Layer: ['LayerHeader', 'PopupContent', 'ScrollArea data-popup-body'],
    Choice: ['Tick', 'ChoiceLabel', 'ChoiceEnd', 'ChosenCheck'],
    TextField: ['FieldFrame'],
    PasswordField: ['IconButton variant=field'],
    CopyFieldLook: ['CopyFieldLook hint', 'Button bleeds=start'],
    SelectField: [
      'OptionsMenu',
      'Menu open',
      'Menu field',
      'Layer field',
      'MenuStartsAtChosen',
      'MenuDivider',
    ],
    FailedLoad: ['InlineAction busyLabel'],
    SearchList: ['SearchField input', 'SearchField fromRow'],
    Row: ['FittingText wraps'],
    WayBone: ['RowLine look=way'],
    DataTable: ['ScrollArea sideways'],
    ScrollArea: ['ScrollEdge isAlsoWide'],
    Meter: ['ShareBar tone=problem'],
    StepAction: ['FormMessage room'],
  },
};
const PROGRAM = {timeout: 60_000};

test('every core part, and every variant and state in use, has a measured sample', PROGRAM, () => {
  expect(
    missingSamples(
      sourcesOfToday(),
      [...Object.values(COMPONENTS).flat(), ...TEXT_STYLES],
      EXCEPTIONS,
    ),
    'Add a sample with a data-sample name in src/catalogue that sets the prop outright, and what it should measure in test/catalogue/expected.ts (apps/web/docs/frontend-conventions.md, "Components").',
  ).toEqual([]);
});

const PARTS = `import {type ReactNode} from 'react';
  export function Example({size = 'small', tone, wraps, floats = true, hint, onBack, children}: {
    size?: 'small' | 'large'; tone?: 'good' | 'bad'; wraps?: boolean; floats?: boolean;
    hint?: ReactNode; onBack?: () => void; children: ReactNode;
  }) { return <p className={size + tone + floats} hidden={wraps} onClick={onBack}>{children}{hint}</p>; }
  type Filled = {variant?: 'filled'; label?: 'long' | 'count'; width?: 'full' | 'content'};
  export function Press({variant, label, width}:
    Filled | {variant: 'text'; label?: undefined; width?: undefined}) {
    return <p className={[variant, label, width].join()} />;
  }`;
type Extra = {
  parts?: string;
  demo?: string;
  setup?: string;
  imports?: string;
  exceptions?: Partial<Exceptions>;
};
const found = (
  screen: string,
  catalogue: string,
  measured: (string | Expectation)[],
  {parts = '', demo = '', setup = '', imports = '', exceptions}: Extra = {},
) =>
  missingSamples(
    {
      'src/components/core/example.tsx': `${PARTS}${parts}`,
      'src/features/example-page.tsx': `import {Example as Shown, Press} from '@/components/core/example'; ${imports}
        export const Page = ({tone, on}: {tone?: 'good' | 'bad'; on: boolean}) => <>${screen}</>;`,
      'src/catalogue/example.tsx': `import {useState} from 'react';
        import {Example, Press} from '@/components/core/example'; ${imports}
        ${setup}
        export function Samples() { const [on, setOn] = useState(false); return <>${catalogue}</>; }
        export const Demo = () => <>${demo}</>;`,
    },
    measured.map((one) => (typeof one === 'string' ? {sample: one} : one)),
    {unseen: {}, notAsked: {}, shownBy: {}, ...exceptions},
  );
const AT = '(src/features/example-page.tsx:2)';
const PLAIN = `<Example data-sample='plain'>A</Example><p data-sample='press'><Press /></p>`;
const plain = ['plain', 'press'];

test(
  'each value code uses needs its own sample, with its place named when there is none',
  PROGRAM,
  () => {
    const screen = `<Shown size={on ? 'large' : 'small'} tone={tone} wraps floats={false} hint='9' onBack={() => undefined}>A</Shown>
    <Press label='long' width='content' />`;
    expect(found(screen, PLAIN, plain)).toEqual([
      `Example size=large ${AT}`,
      `Example tone=good ${AT}`,
      `Example tone=bad ${AT}`,
      `Example wraps ${AT}`,
      `Example floats=false ${AT}`,
      `Example hint ${AT}`,
      `Example onBack ${AT}`,
      'Press label=long (src/features/example-page.tsx:3)',
      'Press width=content (src/features/example-page.tsx:3)',
    ]);
    const samples = `${PLAIN}<Press data-sample='long' label='long' />
    <Press data-sample='content' {...{width: 'content' as const}} />
    <Example data-sample='wraps' wraps floats={false} hint='9' onBack={() => setOn(!on)}>A</Example>
    {(['good', 'bad'] as const).map((tone) => <Example data-sample={\`tone-\${tone}\`} tone={tone}>A</Example>)}`;
    const measured = [...plain, 'long', 'content', 'wraps', 'tone-good', 'tone-bad'];
    expect(found(screen, samples, measured)).toEqual([`Example size=large ${AT}`]);
    const never = PLAIN.replace("'plain'", "'plain' floats={false}");
    expect(found('<Shown>A</Shown>', never, plain)).toEqual([`Example floats ${AT}`]);
  },
);

test('a sample counts only by a measured name and for what it surely draws', PROGRAM, () => {
  const screen = `<Shown wraps>A</Shown>`;
  const wraps = (sample: string) => `${PLAIN}<Example ${sample}>A</Example>`;
  const missing = [`Example wraps ${AT}`];
  expect(found(screen, wraps(`data-sample='wraps' wraps`), [...plain, 'wraps'])).toEqual([]);
  expect(found(screen, wraps('wraps'), [...plain, 'wraps'])).toEqual(missing);
  expect(found(screen, wraps(`data-sample='wraps' wraps`), plain)).toEqual(missing);
  expect(found(screen, wraps(`data-sample='wraps' wraps={on}`), [...plain, 'wraps'])).toEqual(
    missing,
  );
});

const STATES = `const STATES: Record<'wide' | 'plain-one', {wraps?: boolean}> = {
  wide: {wraps: true}, 'plain-one': {}};`;
const TONES = "'good' | 'bad'";

for (const {what, sample, setup, names, missing} of [
  {
    what: 'a state looked up by the name of its sample',
    sample: `{(['wide', 'plain-one'] as const).map((state) => <Example data-sample={\`x-\${state}\`} wraps={STATES[state].wraps}>A</Example>)}`,
    setup: STATES,
    names: ['x-wide', 'x-plain-one'],
    missing: ['wraps', 'tone=good', 'tone=bad'],
  },
  {
    what: 'a component typed for more than its uses pass',
    sample: `<Of name='x-one' tone='good' /><Of name='x-two' tone='good' />`,
    setup: `const Of = ({name, tone}: {name: 'x-one' | 'x-two'; tone: ${TONES}}) =>
      <Example data-sample={name} tone={tone} wraps>A</Example>;`,
    names: ['x-one', 'x-two'],
    missing: ['tone=good', 'tone=bad'],
  },
  {
    what: 'the variable that is also in its name',
    sample: `<Of tone='good' /><Of tone='bad' />`,
    setup: `const Of = ({tone}: {tone: ${TONES}}) =>
      <Example data-sample={\`x-\${tone}\`} tone={tone} wraps>A</Example>;`,
    names: ['x-good', 'x-bad'],
    missing: [],
  },
  {
    what: 'a list of names, each with its value',
    sample: `{([['x-one', 'good'], ['x-two', 'bad']] as const).map(([name, tone]) => <Example data-sample={name} tone={tone} wraps>A</Example>)}`,
    setup: '',
    names: ['x-one', 'x-two'],
    missing: ['tone=good', 'tone=bad'],
  },
  {
    what: 'a variable whose type is wider than its value',
    sample: `<Example data-sample='x' {...LOOK} wraps>A</Example>`,
    setup: `const LOOK: {tone: ${TONES}} = {tone: 'good'};`,
    names: ['x'],
    missing: ['tone=good', 'tone=bad'],
  },
  {
    what: 'a variable of one value',
    sample: `<Example data-sample='x' {...LOOK} wraps>A</Example><Example data-sample='y' tone='bad'>A</Example>`,
    setup: `const LOOK = {tone: 'good'} as const;`,
    names: ['x', 'y'],
    missing: [],
  },
  {
    what: 'a part drawn on a condition inside its sample',
    sample: `<p data-sample='x'>{on && <Example tone='good' wraps>A</Example>}{on ? <Example tone='bad'>A</Example> : null}</p>`,
    setup: '',
    names: ['x'],
    missing: ['wraps', 'tone=good', 'tone=bad'],
  },
  {
    what: 'a sample shown on a condition',
    sample: `{on && <p data-sample='x'><Example tone='good' wraps>A</Example></p>}{on && <Example data-sample='y' tone='bad'>A</Example>}`,
    setup: '',
    names: ['x', 'y'],
    missing: [],
  },
])
  test(`${what} counts for what a named sample surely passes`, PROGRAM, () => {
    const screen = `<Shown wraps tone={tone}>A</Shown>`;
    const given = found(screen, `${PLAIN}${sample}`, [...plain, ...names], {setup});
    expect(given).toEqual(expect.arrayContaining(missing.map((state) => `Example ${state} ${AT}`)));
    expect(given).toHaveLength(missing.length);
  });

const TAKES = `({look = 'calm', floats = true}: Given) => <p className={look + floats} />`;

for (const [written, part] of [
  ['typed by annotation', `export const Card: FC<Given> = ${TAKES};`],
  ['wrapped in memo', `export const Card = memo<Given>(${TAKES});`],
  [
    'taking its props apart in its body',
    `export function Card(props: Given) {
      const {look = 'calm', floats = true} = props;
      return <p className={look + floats} />;
    }`,
  ],
] as const)
  test(`a part ${written} needs a sample of its defaults`, PROGRAM, () => {
    const parts = `import {type FC, memo} from 'react';
      type Given = {look?: 'calm' | 'loud'; floats?: boolean}; ${part}`;
    const imports = "import {Card} from '@/components/core/example';";
    const sample = `${PLAIN}<Card data-sample='loud' look='loud' />`;
    const given = found('<Card /><Card floats={false} />', sample, [...plain, 'loud'], {
      parts,
      imports,
    });
    expect(given).toEqual([`Card look=calm ${AT}`, `Card floats=false ${AT}`]);
  });

test('props a screen spreads on a condition need a sample, set or left out', PROGRAM, () => {
  const screen = `<Shown tone='bad' {...(on && {tone: 'good' as const, wraps: true})}>A</Shown>`;
  expect(found(screen, PLAIN, plain)).toEqual([
    `Example tone=good ${AT}`,
    `Example tone=bad ${AT}`,
    `Example wraps ${AT}`,
  ]);
});

const pressed = (name: string) => `<button data-sample='${name}' onClick={() => undefined} />`;
const SHEET = `<Sheet tall opener={null} />`;
const TALL = {sample: '[data-layer]', opener: 'tall-open'};

for (const {what, demo, measured, isShown} of [
  {
    what: 'one opener, measured',
    demo: `${pressed('tall-open')}${SHEET}`,
    measured: [TALL],
    isShown: true,
  },
  {
    what: 'one opener, not measured',
    demo: `${pressed('tall-open')}${SHEET}`,
    measured: [],
    isShown: false,
  },
  {
    what: 'two openers, one of them measured',
    demo: `${pressed('tall-open')}${pressed('low-open')}${SHEET}`,
    measured: [TALL],
    isShown: false,
  },
  {
    what: 'a named line beside its opener',
    demo: `${pressed('tall-open')}<p data-sample='sent'>Sent 2 times</p>${SHEET}`,
    measured: [TALL],
    isShown: true,
  },
  {
    what: 'a button measured in place beside its opener',
    demo: `${pressed('tall-open')}${pressed('beside')}${SHEET}`,
    measured: [TALL, {sample: 'beside'}],
    isShown: true,
  },
  {
    what: 'a button measured inside it',
    demo: `${pressed('tall-open')}<Sheet tall opener={null} action={${pressed('undo')}} />`,
    measured: [TALL, {sample: 'undo', opener: 'tall-open'}],
    isShown: true,
  },
])
  test(`a sheet with ${what} counts as ${isShown ? 'shown' : 'missing'}`, PROGRAM, () => {
    const parts = `
      export function Sheet({opener, tall, action}: {
        opener: Element | null; tall?: boolean; action?: ReactNode;
      }) { return <div hidden={!opener}>{tall}{action}</div>; }`;
    const imports = "import {Sheet} from '@/components/core/example';";
    expect(found(SHEET, PLAIN, [...plain, ...measured], {parts, demo, imports})).toEqual(
      isShown
        ? []
        : [
            'Sheet (src/components/core/example.tsx)',
            'Sheet tall (src/features/example-page.tsx:2)',
          ],
    );
  });

test('use inside core is no sample, and a listed piece is excused there only', PROGRAM, () => {
  const inside = `
    export function Piece() { return <Example wraps>A</Example>; }
    export function Whole() { return <><Piece /><Press variant='text' /></>; }`;
  const core = (state: string, line: number) =>
    `${state} (src/components/core/example.tsx:${line})`;
  const line = PARTS.split('\n').length + 1;
  const exceptions = {shownBy: {Example: ['Piece', 'Press variant=text']}};
  const extra = {parts: inside, exceptions};
  expect(found(`<Press variant='text' />`, PLAIN, plain, extra)).toEqual([
    'Whole (src/components/core/example.tsx)',
    core('Example wraps', line),
    `Press variant=text ${AT}`,
  ]);
  expect(found('', PLAIN, ['press'], extra)).toContain('Example (shows other parts)');
});

test(
  'an exception holds for a prop of one part or of all, and is named once it excuses nothing',
  PROGRAM,
  () => {
    const screen = `<Shown wraps hint='9'>A</Shown>`;
    const listed = (...props: string[]) =>
      found(screen, PLAIN, plain, {exceptions: {unseen: {'not drawn': props}}});
    expect(listed('wraps', 'Example hint')).toEqual([]);
    expect(listed('wraps', 'Press hint')).toEqual([
      `Example hint ${AT}`,
      'Press hint (excuses nothing: delete it)',
    ]);
  },
);
