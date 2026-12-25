import {expect, test} from 'vitest';

import {COMPONENTS, TEXT_STYLES} from '../catalogue/expected';
import {type Exceptions, missingSamples, sourcesOfToday} from '../utils/part-samples';

const EXCEPTIONS = {
  unseen: {
    'places a part or finds it': ['className', 'viewportClassName', 'id', 'data-testid'],
    'only where the keyboard goes': [
      'tabIndex',
      'returnTo',
      'TextField refused',
      'CodeField refused',
      'PasswordField refused',
    ],
    'only hands out the element': ['ref', 'titleRef', 'amountRef', 'cancelRef'],
    'only tells the screen what happened': ['onClosed', 'onLight', 'onOpenChange', 'onQueryChange'],
    'only read aloud': ['announced', 'spoken', 'titleAs'],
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
    CopyFieldLook: ['CopyFieldLook hint', 'Button bleeds=start'],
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
  export function Example({size = 'small', tone, wraps, floats = true, hint, onBack, children}: {
    size?: 'small' | 'large'; tone?: 'good' | 'bad'; wraps?: boolean; floats?: boolean;
    hint?: ReactNode; onBack?: () => void; children: ReactNode;
  }) { return <p className={size + tone + floats} hidden={wraps} onClick={onBack}>{children}{hint}</p>; }
  type Filled = {variant?: 'filled'; label?: 'long' | 'count'; width?: 'full' | 'content'};
  export function Press({variant, label, width}:
    Filled | {variant: 'text'; label?: undefined; width?: undefined}) {
    return <p className={[variant, label, width].join()} />;
  }`;
type Extra = {parts?: string; demo?: string; imports?: string; exceptions?: Partial<Exceptions>};
const found = (
  screen: string,
  catalogue: string,
  measured: string[],
  {parts = '', demo = '', imports = '', exceptions}: Extra = {},
) =>
  missingSamples(
    {
      'src/components/core/example.tsx': `${PARTS}${parts}`,
      'src/features/example-page.tsx': `import {Example as Shown, Press} from '@/components/core/example'; ${imports}
        export const Page = ({tone, on}: {tone?: 'good' | 'bad'; on: boolean}) => <>${screen}</>;`,
      'src/catalogue/example.tsx': `import {useState} from 'react';
        import {Example, Press} from '@/components/core/example'; ${imports}
        export function Samples() { const [on, setOn] = useState(false); return <>${catalogue}</>; }
        export const Demo = () => <>${demo}</>;`,
    },
    measured.map((sample) =>
      sample.endsWith('-open') ? {sample: '[data-layer]', opener: sample} : {sample},
    ),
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

test('what a button opens counts by the name of that button', PROGRAM, () => {
  const sheet = `
    export function Sheet({opener, tall}: {opener: Element | null; tall?: boolean}) {
      return <div hidden={!opener}>{tall}</div>;
    }`;
  const demo = `<button data-sample='tall-open' onClick={() => undefined} />
    <p data-sample='sent'>Sent 2 times</p><Sheet tall opener={null} />`;
  const core = "import {Sheet} from '@/components/core/example';";
  const all = (demo: string, measured: string[]) =>
    found('<Sheet tall opener={null} />', PLAIN, [...plain, ...measured], {
      parts: sheet,
      demo,
      imports: core,
    });
  const missing = [
    'Sheet (src/components/core/example.tsx)',
    'Sheet tall (src/features/example-page.tsx:2)',
  ];
  expect(all(demo, ['tall-open'])).toEqual([]);
  expect(all(demo, ['other-open'])).toEqual(missing);
  const two = demo.replace(
    '<Sheet',
    "<button data-sample='low-open' onClick={() => undefined} /><Sheet",
  );
  expect(all(two, ['tall-open'])).toEqual(missing);
  expect(all(two, ['tall-open', 'low-open'])).toEqual([]);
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
