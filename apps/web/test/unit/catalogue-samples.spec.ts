import {expect, test} from 'vitest';

import {
  type Sources,
  catalogueTestsOfToday,
  missingSamples,
  sourcesOfToday,
  unmeasuredSamples,
} from '../utils/part-samples';

const EXCEPTIONS = {
  pieces: {
    'draws nothing: tells the headings below it where to stop': ['GroupTop'],
    'an amount inside a sentence: Figure is shown in every size': ['MoneyWords'],
    'only keeps the room of the longest label': ['WidestLabel'],
  },
  unseen: {
    'places a part or finds it': ['className', 'viewportClassName', 'style', 'id', 'data-testid'],
    'only whether the Tab key stops there': ['tabIndex'],
    'only read aloud': ['announced', 'sideLabel', 'spoken', 'titleAs'],
    'only the room an amount is fitted to': ['longest'],
    'only where the next step is scrolled to': ['placesItself'],
  },
};
const PROGRAM_TIMEOUT_MS = 60_000;

const DOC = 'apps/web/docs/frontend-conventions.md, "Components"';

test(
  'every core part, and every variant and state a screen uses, has a sample on the catalogue page',
  {timeout: PROGRAM_TIMEOUT_MS},
  () => {
    expect(
      missingSamples(sourcesOfToday(), EXCEPTIONS),
      `Add a sample in src/catalogue for each (${DOC}).`,
    ).toEqual([]);
  },
);

test('every named sample on the catalogue page is measured', () => {
  expect(
    unmeasuredSamples(sourcesOfToday(), catalogueTestsOfToday()),
    `Add what each should measure to test/catalogue/expected.ts (${DOC}).`,
  ).toEqual([]);
});

const PART = `import {type ReactNode} from 'react';
  const SIZES = {small: 'size-4', large: 'size-6'} as const;
  export function Example({size = 'small', wraps, hint, spoken, children}: {
    size?: keyof typeof SIZES; wraps?: boolean; hint?: ReactNode; spoken?: string; children: ReactNode;
  }) { return <p aria-label={spoken} className={SIZES[size]} hidden={wraps}>{children}{hint}</p>; }
  export function Unused() { return <p />; }
  export function Piece() { return <p />; }`;
const example = (screen: string, catalogue: string): Sources => ({
  'src/components/core/example.tsx': PART,
  'src/features/home/components/example-page.tsx': `import {Example as Shown} from '@/components/core/example';
    export const Page = () => <>${screen}</>;`,
  'src/catalogue/example.tsx': `import {Example, Unused} from '@/components/core/example';
    export const Samples = () => <>${catalogue}</>;`,
});
const exceptions = {
  pieces: {'part of another': ['Piece']},
  unseen: {'only read aloud': ['spoken']},
};

test(
  'a part, variant or state without a sample is named with the place that uses it',
  {timeout: PROGRAM_TIMEOUT_MS},
  () => {
    const screen = `<Shown size={location.hash ? 'large' : 'small'} wraps hint='Up to 9' spoken='A'>A</Shown>
      <Shown size={chosen}>A</Shown>`;
    const page = 'src/features/home/components/example-page.tsx:2';
    expect(missingSamples(example(screen, '<Example>A</Example>'), exceptions)).toEqual([
      'Unused (src/components/core/example.tsx)',
      `Example size=large (${page})`,
      `Example wraps (${page})`,
      `Example hint (${page})`,
      'Example size (src/features/home/components/example-page.tsx:3)',
    ]);
  },
);

test(
  'a state counts as shown however the sample passes it, and one no screen uses is not asked for',
  {timeout: PROGRAM_TIMEOUT_MS},
  () => {
    const catalogue = `<Unused />
      {(['small', 'large'] as const).map((size) => <Example key={size} size={size}>A</Example>)}
      <Example {...{hint: 'Up to 9'}}>A</Example>`;
    const screen = `<Shown size='large' wraps={false} hint='Up to 9'>A</Shown>`;
    expect(missingSamples(example(screen, catalogue), exceptions)).toEqual([]);
  },
);

test('a sample is measured by its name, also when either name is made from a list', () => {
  const samples = `<p data-sample='bones-still' /><p data-sample='link-hover' />
    {['bar'].map((place) => <p data-sample={\`line-\${place}\`} />)}<p data-sample='field-focus' />`;
  const tests = {
    'test/catalogue/expected.ts': `const all = [{sample: 'line-bar'}, {sample: 'bones'},
      ...['field'].map((kind) => ({sample: \`\${kind}-focus\`}))];
      page.locator('[data-sample="link-hover"]');
      page.locator(\`\${sample}\${part}\`);`,
  };
  expect(unmeasuredSamples({'src/catalogue/example.tsx': samples}, tests)).toEqual([
    'bones-still (src/catalogue/example.tsx)',
  ]);
});
