import {expect, test} from 'vitest';

import {COMPONENTS, TEXT_STYLES} from '../catalogue/expected';
import {missingSamples, sourcesOfToday} from '../utils/part-samples';

const EXCEPTIONS = {
  unseen: {
    'places a part or finds it': ['className', 'viewportClassName', 'style', 'id', 'data-testid'],
    'only where the keyboard goes': ['tabIndex', 'refused'],
    'only read aloud': ['announced', 'sideLabel', 'spoken', 'titleAs'],
    'only the room an amount is fitted to': ['longest'],
    'only where the next step is scrolled to': ['placesItself'],
  },
  notAsked: {
    'draws nothing: tells the headings below it where to stop': ['GroupTop'],
    'an amount inside a sentence: Figure is shown in every size': ['MoneyWords'],
    'only keeps the room of the longest label': ['WidestLabel'],
    'measured once a button on the page raises or shows it': ['Notices', 'Tooltip'],
  },
  shownBy: {
    Layer: ['LayerHeader', 'PopupContent', 'ScrollArea data-popup-body'],
    Dialog: ['FailingLine'],
    Choice: ['Tick', 'ChoiceLabel', 'ChoiceEnd', 'ChosenCheck'],
    TextField: ['FieldFrame'],
    PasswordField: ['IconButton variant=field'],
    CopyFieldLook: ['CopyFieldLook hint', 'CopyFieldLook copyLabel', 'Button bleeds=start'],
    SelectField: ['Menu open', 'MenuStartsAtChosen', 'MenuDivider'],
    FailedLoad: ['InlineAction busyLabel'],
    SearchList: ['SearchField input', 'SearchField fromRow'],
    PaymentCalendar: ['FittingText whole'],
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
  export function Example({size = 'small', tone, wraps, hint, spoken, children}: {
    size?: 'small' | 'large'; tone?: 'good' | 'bad'; wraps?: boolean; hint?: ReactNode;
    spoken?: string; children: ReactNode;
  }) { return <p aria-label={spoken} className={size + tone} hidden={wraps}>{children}{hint}</p>; }
  type Filled = {variant?: 'filled'; label?: 'long' | 'count'; width?: 'full' | 'content'};
  export function Press({variant, label, width}:
    Filled | {variant: 'text'; label?: undefined; width?: undefined}) {
    return <p className={[variant, label, width].join()} />;
  }`;
const found = (screen: string, catalogue: string, measured: string[], more = '', imports = '') =>
  missingSamples(
    {
      'src/components/core/example.tsx': `${PARTS}${more}`,
      'src/features/example-page.tsx': `import {Example as Shown, Press} from '@/components/core/example'; ${imports}
        export const Page = ({tone, on}: {tone?: 'good' | 'bad'; on: boolean}) => <>${screen}</>;`,
      'src/catalogue/example.tsx': `import {useState} from 'react';
        import {Example, Press} from '@/components/core/example'; ${imports}
        export function Samples() { const [on, setOn] = useState(false); return <>${catalogue}</>; }`,
    },
    measured.map((sample) =>
      sample.endsWith('-open') ? {sample: '[data-layer]', opener: sample} : {sample},
    ),
    {
      unseen: {'only read aloud': ['spoken']},
      notAsked: {},
      shownBy: {Example: ['Piece', 'Press variant=text']},
    },
  );
const AT = '(src/features/example-page.tsx:2)';
const PLAIN = `<Example data-sample='plain'>A</Example><p data-sample='press'><Press /></p>`;
const plain = ['plain', 'press'];

test(
  'each value code uses needs its own sample, with its place named when there is none',
  PROGRAM,
  () => {
    const screen = `<Shown size={on ? 'large' : 'small'} tone={tone} wraps hint='9' spoken='A'>A</Shown>
    <Press label='long' width='content' />`;
    expect(found(screen, PLAIN, plain)).toEqual([
      `Example size=large ${AT}`,
      `Example tone=good ${AT}`,
      `Example tone=bad ${AT}`,
      `Example wraps ${AT}`,
      `Example hint ${AT}`,
      'Press label=long (src/features/example-page.tsx:3)',
      'Press width=content (src/features/example-page.tsx:3)',
    ]);
    const samples = `${PLAIN}<Press data-sample='long' label='long' />
    <Press data-sample='content' {...{width: 'content' as const}} />
    <Example data-sample='wraps' wraps hint='9'>A</Example>
    {(['good', 'bad'] as const).map((tone) => <Example data-sample={\`tone-\${tone}\`} tone={tone}>A</Example>)}`;
    const measured = [...plain, 'long', 'content', 'wraps', 'tone-good', 'tone-bad'];
    expect(found(screen, samples, measured)).toEqual([`Example size=large ${AT}`]);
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

test('what a button opens counts by the name of that button', PROGRAM, () => {
  const sheet = `
    export function Sheet({opener, tall}: {opener: Element | null; tall?: boolean}) {
      return <div hidden={!opener}>{tall}</div>;
    }`;
  const sheets = `${PLAIN}<><button data-sample='tall-open' /><Sheet tall opener={null} /></>`;
  const core = "import {Sheet} from '@/components/core/example';";
  const all = (measured: string[]) =>
    found('<Sheet tall opener={null} />', sheets, measured, sheet, core);
  expect(all([...plain, 'tall-open'])).toEqual([]);
  expect(all([...plain, 'other-open'])).toEqual([
    'Sheet (src/components/core/example.tsx)',
    'Sheet tall (src/features/example-page.tsx:2)',
  ]);
});

test('use inside core is no sample, and a listed piece is excused there only', PROGRAM, () => {
  const inside = `
    export function Piece() { return <Example wraps>A</Example>; }
    export function Whole() { return <><Piece /><Press variant='text' /></>; }`;
  const core = (state: string, line: number) =>
    `${state} (src/components/core/example.tsx:${line})`;
  const line = PARTS.split('\n').length + 1;
  expect(found(`<Press variant='text' />`, PLAIN, plain, inside)).toEqual([
    'Whole (src/components/core/example.tsx)',
    core('Example wraps', line),
    `Press variant=text ${AT}`,
  ]);
  expect(found('', PLAIN, ['press'], inside)).toContain('Example (shows other parts)');
});
