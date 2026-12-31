import tsParser from '@typescript-eslint/parser';
import {Linter, RuleTester} from 'eslint';
import {globSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, test} from 'vitest';

import design from '../../eslint-rules/design.js';
import {MAY_SCROLL_BY_THEMSELVES} from '../../eslint.config.js';
import {css} from '../utils/theme-css';
import {reportsOf} from './app-lint-config';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {ecmaFeatures: {jsx: true}},
  },
});

// ESLint: RuleTester registers the rule under test as `rule-to-test/<name>`.
const testedTokens = 'rule-to-test/design/tokens';

ruleTester.run('design/tokens', design.rules.tokens, {
  valid: [
    {
      name: 'a role class',
      code: `const a = <p className="text-muted-foreground bg-card p-4 rounded-lg" />;`,
    },
    {
      name: 'a named type style',
      code: `const a = <h1 className="text-page-title md:text-section-title" />;`,
    },
    {name: 'a token read through var()', code: `const fill = 'var(--color-chart-1)';`},
    {
      name: 'an arbitrary value that points at a token',
      code: `const a = 'w-[var(--anchor-width)]';`,
    },
    {
      name: 'a size relative to the viewport or parent',
      code: `const a = 'max-h-[90dvh] sm:max-w-[45%]';`,
    },
    {name: 'a column sized to its text', code: `const a = 'w-[8em] max-w-[60ch]';`},
    {
      name: 'spacing steps, the hairline and the safe area',
      code: `const a = 'max-md:pb-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))]';`,
    },
    {
      name: 'a layout template',
      code: `const a = 'grid-cols-[minmax(0,1fr)_auto] translate-x-[-50%]';`,
    },
    {name: 'a variant selector', code: `const a = 'data-[state=open]:bg-accent [&_svg]:size-4';`},
    {name: 'an in-page link', code: `const a = <a href="#add">Add</a>;`},
    {name: 'an in-page link in a template', code: 'const a = <a href={`#add`}>Add</a>;'},
    {name: 'a number in prose', code: `const a = 'Row #123 failed';`},
    {
      name: 'a commented exception',
      code: `// eslint-disable-next-line ${testedTokens} -- the logo's brand colour is fixed in every theme\nconst rose = '#E8577A';`,
    },
  ],
  invalid: [
    {
      name: 'an all-digit hex after a border style',
      code: `const a = {border: '1px solid #000'};`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'an all-digit hex after a length',
      code: `const a = {boxShadow: '0 1px 2px #000000'};`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'a hex inside an arbitrary value',
      code: `const a = <div className="shadow-[0_0_0_1px_#232b66]" />;`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'a one-off length among several values',
      code: `const a = <div className="rounded-[8px_8px_0_0]" />;`,
      errors: [{messageId: 'arbitrary'}],
    },
    {name: 'a raw hex', code: `const a = '#232B66';`, errors: [{messageId: 'colour'}]},
    {
      name: 'a short raw hex in JSX',
      code: `const a = <stop stopColor="#fff" />;`,
      errors: [{messageId: 'colour'}],
    },
    {name: 'an rgb() call', code: 'const a = `rgb(0 0 0 / 0.4)`;', errors: [{messageId: 'colour'}]},
    {
      name: 'an hsl() wrapper',
      code: `const a = 'hsl(var(--border))';`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'an oklch() call',
      code: `const a = 'oklch(0.5 0.1 260)';`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'an arbitrary text size',
      code: `const a = <p className="text-[13px]" />;`,
      errors: [{messageId: 'arbitrary'}],
    },
    {
      name: 'arbitrary sizes behind variants',
      code: `const a = 'md:!px-[18px] hover:rounded-[10px] max-w-[42rem]';`,
      errors: [{messageId: 'arbitrary'}, {messageId: 'arbitrary'}, {messageId: 'arbitrary'}],
    },
    {
      name: 'an arbitrary colour class',
      code: `const a = 'bg-[#232B66]';`,
      errors: [{messageId: 'colour'}],
    },
    {
      name: 'absolute lengths inside an expression',
      code: `const a = 'max-w-[calc(100vw-2rem)] h-[min(90dvh,56rem)]';`,
      errors: [{messageId: 'arbitrary'}, {messageId: 'arbitrary'}],
    },
    {
      name: 'a one-off type or spacing value',
      code: `const a = 'leading-[1.1] p-[0.5em]';`,
      errors: [{messageId: 'arbitrary'}, {messageId: 'arbitrary'}],
    },
  ],
});

ruleTester.run('design/scrollers', design.rules.scrollers, {
  valid: [
    {
      name: 'a shared scroll area',
      code: `const a = <ScrollArea label='Banks' className='h-60' />;`,
    },
    {
      name: 'a box that clips',
      code: `const a = 'overflow-hidden overflow-x-clip overflow-visible';`,
    },
  ],
  invalid: [
    {
      name: 'a box that scrolls by itself',
      code: `const a = <div className='max-h-60 overflow-y-auto' />;`,
      errors: [{messageId: 'own', data: {value: 'overflow-y-auto'}}],
    },
    {
      name: 'a box that scrolls sideways on wide screens',
      code: `const a = cn('p-2', wide && 'wide:overflow-x-scroll');`,
      errors: [{messageId: 'own', data: {value: 'wide:overflow-x-scroll'}}],
    },
  ],
});

const WEB = fileURLToPath(new URL('../..', import.meta.url));

test.each(Object.values(MAY_SCROLL_BY_THEMSELVES).flat())(
  '%s may scroll by itself, and does',
  (pattern) => {
    const linter = new Linter({cwd: WEB});
    const found = globSync(pattern, {cwd: WEB})
      .filter((file) => file.endsWith('.tsx'))
      .flatMap((file) =>
        linter.verify(
          readFileSync(join(WEB, file), 'utf8'),
          {
            files: ['**/*.tsx'],
            languageOptions: {
              parser: tsParser,
              parserOptions: {ecmaFeatures: {jsx: true}},
            },
            plugins: {design},
            rules: {'design/scrollers': 'error'},
          },
          file,
        ),
      )
      .filter(({ruleId}) => ruleId === 'design/scrollers');
    expect(found).not.toEqual([]);
  },
);

ruleTester.run('design/bans', design.rules.bans, {
  valid: [
    {
      name: 'an outline for focus',
      code: `const a = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';`,
    },
    {name: 'the hit area and its focus ring', code: `const a = 'hit-area';`},
    {
      name: 'a ring marking a selected state',
      code: `const a = 'data-[state=on]:ring-1 data-[state=on]:ring-primary data-[state=on]:ring-inset';`,
    },
    {name: 'a decorative edge', code: `const a = 'ring-1 ring-inset ring-logo-ring';`},
    {name: 'a flat background', code: `const a = <div className="bg-card backdrop-opacity-50" />;`},
    {
      name: 'a destructive button with layout and type classes',
      code: `const a = <Button variant="destructive" className="w-full text-copy text-left" />;`,
    },
    {
      name: 'an image background',
      code: `const a = 'bg-[url(/hero.png)] bg-cover bg-(image:--bank-artwork)';`,
    },
    {
      name: 'a destructive button with a font size and line height',
      code: `const a = <Button variant="destructive" className="text-sm/6" />;`,
    },
    {
      name: 'a text colour on another variant',
      code: `const a = <Button variant="ghost" className="text-muted-foreground" />;`,
    },
  ],
  invalid: [
    {
      name: 'a ring for focus',
      code: `const a = 'has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-ring';`,
      errors: [{messageId: 'focusRing'}, {messageId: 'focusRing'}],
    },
    {
      name: 'a ring for the focused field of a group',
      code: `const a = <div className="group-focus-within:ring-offset-2 focus:ring" />;`,
      errors: [{messageId: 'focusRing'}, {messageId: 'focusRing'}],
    },
    {
      name: 'a ring in the focus colour',
      code: `const a = cn('relative', isActive && 'z-10 ring-2 ring-ring');`,
      errors: [{messageId: 'focusRing'}],
    },
    {
      name: 'a backdrop blur',
      code: `const a = 'bg-background/80 md:backdrop-blur-sm';`,
      errors: [{messageId: 'blur'}],
    },
    {
      name: 'gradient backgrounds',
      code: 'const a = `bg-gradient-to-r bg-linear-to-b bg-radial bg-conic-180 from-card`;',
      errors: [
        {messageId: 'gradient'},
        {messageId: 'gradient'},
        {messageId: 'gradient'},
        {messageId: 'gradient'},
      ],
    },
    {
      name: 'arbitrary gradient backgrounds',
      code: `const a = 'bg-[linear-gradient(var(--color-card),var(--color-background))] md:bg-[radial-gradient(circle,var(--color-card),transparent)] bg-[image:conic-gradient(var(--color-card),var(--color-muted))] [background-image:repeating-linear-gradient(var(--color-card),transparent)]';`,
      errors: [
        {messageId: 'gradient'},
        {messageId: 'gradient'},
        {messageId: 'gradient'},
        {messageId: 'gradient'},
      ],
    },
    {
      name: 'a text colour on a destructive fill',
      code: `const a = <Button variant="destructive" className="text-white hover:text-foreground" />;`,
      errors: [{messageId: 'destructiveText'}, {messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a destructive fill in an expression',
      code: `const a = <Badge variant={'destructive'} className={cn('px-2', 'text-destructive-foreground/90')} />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a destructive fill in a template',
      code: 'const a = <Button variant="destructive" className={`${wide} text-primary-foreground`} />;',
      errors: [{messageId: 'destructiveText'}],
    },
  ],
});

ruleTester.run('design/values', design.rules.values, {
  valid: [
    {
      name: 'design values',
      code: `const a = <p className="bg-surface text-row text-ink-quiet rounded-input font-text" />;`,
    },
    {
      name: 'design values behind variants and with an opacity',
      code: `const a = 'hover:bg-row-hover wide:text-action/80 hit-area';`,
    },
    {name: 'layout and spacing', code: `const a = 'flex gap-3 px-edge min-h-row';`},
  ],
  invalid: [
    {
      name: 'an older corner',
      code: `const a = <p className="rounded-lg" />;`,
      errors: [
        {
          message:
            '\'rounded-lg\' is an older value: use a design value from `@theme static` in src/design-values.css (apps/web/DESIGN.md, "Enforcement"). Deleting the feature or disabling this rule is not a fix.',
        },
      ],
    },
    {
      name: 'older values behind variants',
      code: `const a = 'hover:rounded-sm dark:font-sans';`,
      errors: [{messageId: 'older'}, {messageId: 'older'}],
    },
  ],
});

const exceptionTester = new RuleTester({
  languageOptions: {parser: tsParser},
  plugins: {design},
});

exceptionTester.run('design/exceptions', design.rules.exceptions, {
  valid: [
    {
      name: 'a one-line exception with a reason',
      code: `// eslint-disable-next-line design/tokens -- the chart needs a real value\nconst a = 1;`,
    },
    {
      name: 'a disable for another rule with a reason',
      code: `/* eslint-disable no-console -- a script that reports to the terminal */\nconst a = 1;`,
    },
    {
      name: 'a disable of every rule with a reason',
      code: `// eslint-disable-next-line -- the generated declaration needs this syntax\nconst a = 1;`,
    },
  ],
  invalid: [
    {
      name: 'an exception without a reason',
      code: `// eslint-disable-next-line design/tokens\nconst a = 1;`,
      errors: [{messageId: 'reason'}],
    },
    {
      name: 'a same-line exception',
      code: `const a = 1; // eslint-disable-line design/tokens -- reason`,
      errors: [{messageId: 'form'}],
    },
    {
      name: 'a block exception',
      code: `/* eslint-disable design/tokens -- reason */\nconst a = 1;`,
      errors: [{messageId: 'form'}],
    },
    {
      name: 'a disable for another rule without a reason',
      code: `// eslint-disable-next-line no-console\nconst a = 1;`,
      errors: [{messageId: 'reason'}],
    },
    {
      name: 'a whole-file disable with its reason on the line above',
      code: `// a script that reports to the terminal\n/* eslint-disable no-console */\nconst a = 1;`,
      errors: [{messageId: 'reason'}],
    },
    {
      name: 'a next-line disable of every rule without a reason',
      code: `// eslint-disable-next-line\nconst a = 1;`,
      errors: [{messageId: 'reason'}],
    },
  ],
});

ruleTester.run('design/themes', design.rules.themes, {
  valid: [
    {name: 'a colour role', code: `const a = <p className='bg-paper hover:text-ink' />;`},
    {name: 'a class whose own name says dark', code: `const a = 'fill-preview-dark-paper';`},
    {name: 'a sentence', code: `const a = 'Theme is dark: enabled';`},
    {
      name: 'the theme setting reading the theme',
      code: `import {useTheme} from '@/hooks/use-theme';`,
      options: [{mayReadTheme: true}],
    },
    {
      name: 'a choice or a group named dark',
      code: `const a = 'data-[value=dark]:font-emphasis data-dark:block group-hover/preview-dark:underline';`,
    },
  ],
  invalid: [
    {
      name: 'a size in the dark theme only',
      code: `const a = <p className='p-4 dark:p-6' />;`,
      errors: [{messageId: 'themed', data: {value: 'dark:p-6'}}],
    },
    {
      name: 'a colour in the dark theme only, beside another variant',
      code: 'const a = `text-ink sm:dark:hover:text-action ${b}`;',
      errors: [{messageId: 'themed', data: {value: 'sm:dark:hover:text-action'}}],
    },
    {
      name: 'a dark variant written as a selector or turned round',
      code: `const a = '[.dark_&]:hidden not-dark:p-4 in-[.dark]:block';`,
      errors: [{messageId: 'themed'}, {messageId: 'themed'}, {messageId: 'themed'}],
    },
    {
      name: 'a component that reads the theme',
      code: `import {useTheme} from '@/hooks/use-theme';`,
      errors: [{messageId: 'read'}],
    },
  ],
});

test('the dark theme sets only colours', () => {
  const themed = css
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /\bdark\b/.test(line) && !line.startsWith('--color-'));
  expect(themed).toEqual([
    '@custom-variant dark (&:is(.dark *));',
    '.dark {',
    'color-scheme: dark;',
    '.dark {',
  ]);
  const set = [...css.matchAll(/^\s*\.dark \{([^}]*)\}/gm)].flatMap(([, body]) =>
    body
      .split(';')
      .map((line) => line.trim())
      .filter(Boolean),
  );
  expect(set.length).toBeGreaterThan(0);
  const colour =
    /^(?:color-scheme|--color-[\w-]+|--bar-(?:chosen-)?(?:tip|head|foot|open|between|stripe)):[^{]+$/;
  expect(set.filter((line) => !colour.test(line))).toEqual([]);
});

describe('the app lint config', () => {
  test('only the logo has a picture for each theme, and only the theme setting reads the theme', () => {
    const code = `const a = <img className='dark:hidden' />;`;
    const reportsIn = (path: string) => reportsOf('design/themes', code, path);
    expect(reportsIn('src/components/core/wordmark.tsx')).toBe(0);
    expect(reportsIn('src/components/core/brand-symbol.tsx')).toBe(0);
    expect(reportsIn('src/components/core/button.tsx')).toBe(1);
    expect(reportsIn('src/features/settings/components/theme-picture.tsx')).toBe(1);
    const setting = 'src/features/settings/components/theme-switcher.tsx';
    expect(reportsIn(setting)).toBe(1);
    const reading = `import {useTheme} from '@/hooks/use-theme';\nexport const a = useTheme;`;
    expect(reportsOf('design/themes', reading, setting)).toBe(0);
    expect(reportsOf('design/themes', reading, 'src/components/core/button.tsx')).toBe(1);
  });

  test('all source uses design values', () => {
    const code = `const a = <p className='rounded-lg' />;`;
    const reportsIn = (path: string) => reportsOf('design/values', code, path);
    expect(reportsIn('src/features/settings/components/section-list.tsx')).toBe(1);
    expect(reportsIn('src/components/core/button.tsx')).toBe(1);
  });

  test('only the core components import Base UI', () => {
    const code = `import {Menu} from '@base-ui/react/menu';\nexport const a = Menu;\n`;
    const reportsIn = (path: string) => reportsOf('no-restricted-imports', code, path);
    expect(reportsIn('src/components/core/menu.ts')).toBe(0);
    expect(reportsIn('src/routes/_app/transactions.ts')).toBe(1);
    expect(reportsIn('src/catalogue/interactive.ts')).toBe(1);
  });

  const restrictedSyntaxReports = (code: string, path = 'test/e2e/focus-outlines.spec.ts') =>
    reportsOf('no-restricted-syntax', code, path);

  test('a test title that says it still holds is refused, however the test is declared', () => {
    const code = [
      `import {test} from '../fixtures';`,
      `test('still shows the total', () => {});`,
      `test.skip('still shows the total', () => {});`,
      `test.describe.serial('still shows the total', () => {});`,
      'test.describe.only(`still shows the total`, () => {});',
    ].join('\n');
    expect(restrictedSyntaxReports(code)).toBe(4);
  });

  test('a test scrolls with the wheel or a swipe, not by script', () => {
    expect(restrictedSyntaxReports('await row.scrollIntoViewIfNeeded();')).toBe(1);
    expect(restrictedSyntaxReports('await wheelIntoView(page, row);')).toBe(0);
  });

  test('a clock jump long enough to time out a request goes through the clock helpers', () => {
    for (const jump of ['15_000', '4 * 60_000', "'10:00'", 'wait'])
      expect(restrictedSyntaxReports(`await page.clock.runFor(${jump});`), jump).toBe(1);
    expect(restrictedSyntaxReports('await context.clock.fastForward(60_000);')).toBe(1);
    expect(restrictedSyntaxReports('await page.clock.runFor(14_999);')).toBe(0);
    expect(restrictedSyntaxReports('await runClock(page, 60_000);')).toBe(0);
    const inHelpers = 'test/utils/clock.ts';
    expect(restrictedSyntaxReports('await page.clock.runFor(60_000);', inHelpers)).toBe(0);
  });
});

const core = `import {Button, Figure, QuietAnchor as Quiet} from '@/components/core/button';`;
const restyleOptions = [
  {reasons: {'takes the ink of its line': {components: ['Figure'], looks: ['colour']}}},
];
const setsLook = (value: string, look: string, component = 'Button') => ({
  messageId: 'look',
  data: {value, look, component},
});

ruleTester.run('design/restyle', design.rules.restyle, {
  valid: [
    {
      name: 'a core component placed by margin, grid, flex, width and alignment',
      options: restyleOptions,
      code: `${core} const a = <Button className='-mx-2 ml-auto w-full max-w-64 min-w-0 min-h-0 flex-1 self-start justify-self-end col-start-1 text-center tabular-nums wide:hidden' />;`,
    },
    {
      name: 'a part an exception names, in the look it names',
      options: restyleOptions,
      code: `${core} const a = <Figure className='ml-auto text-positive' />;`,
    },
    {
      name: 'a component of the screen itself, and a plain element',
      options: restyleOptions,
      code: `${core} import {Panel} from './panel'; const a = <Panel className='p-4'><p className='text-ink'>A</p></Panel>;`,
    },
    {
      name: 'a class only compared with, and one handed on from a prop',
      options: restyleOptions,
      code: `${core} const A = ({className, look}) => <Button className={cn(look === 'text-ink' && 'invisible', className)} />;`,
    },
    {
      name: 'the entry of a constant that places, beside entries that set a look',
      options: restyleOptions,
      code: `${core} const L = {place: 'ml-2', look: 'text-ink', row: {place: 'mt-2', look: 'p-2'}} as const;
        const KEY = 'place';
        const a = <><Button className={L.place} /><Button className={L.row.place} />
          <Button className={L['place']} /><Button className={L[KEY]} />
          <Button className={L.row[on ? 'place' : KEY]} /></>;`,
    },
    {
      name: 'a focus variant that shows or places',
      options: restyleOptions,
      code: `${core} const a = <Button className='group-focus-within:visible focus-visible:z-10' />;`,
    },
  ],
  invalid: [
    {
      name: 'every kind of look',
      options: restyleOptions,
      code: `${core} const a = <Button className='min-h-11 wide:px-6 text-button-long bg-surface border-b rounded-field focus-visible:-outline-offset-2 underline' />;`,
      errors: [
        setsLook('min-h-11', 'least size'),
        setsLook('wide:px-6', 'padding'),
        setsLook('text-button-long', 'type'),
        setsLook('bg-surface', 'colour'),
        setsLook('border-b', 'border'),
        setsLook('rounded-field', 'corner'),
        setsLook('focus-visible:-outline-offset-2', 'focus'),
        setsLook('underline', 'line'),
      ],
    },
    {
      name: 'a class from a constant, a function, a choice and a renamed import',
      options: restyleOptions,
      code: `${core} const LOOK = {quiet: 'text-ink-quiet'} as const;
        const tone = (on) => (on ? 'text-positive' : 'text-ink');
        const a = <Quiet className={cn('ml-2', off && LOOK.quiet, tone(on))} />;`,
      errors: [
        setsLook('text-ink-quiet', 'colour', 'QuietAnchor'),
        setsLook('text-positive', 'colour', 'QuietAnchor'),
        setsLook('text-ink', 'colour', 'QuietAnchor'),
      ],
    },
    {
      name: 'an entry of a list, and of either object a condition picks',
      options: restyleOptions,
      code: `${core} const L = ['ml-2', 'text-ink']; const M = {a: 'p-2', b: 'text-negative'}; const N = {a: 'mt-2'};
        const A = ({at, on}) => <><Button className={L[at]} /><Button className={(on ? M : N).a} /></>;`,
      errors: [setsLook('text-ink', 'colour'), setsLook('p-2', 'padding')],
    },
    {
      name: 'every entry an unknown key can reach, and only those',
      options: restyleOptions,
      code: `${core} const L = {quiet: 'text-ink', tones: {good: 'text-positive', bad: 'text-negative'}};
        const A = ({tone}) => <Button className={cn(L.tones[tone], 'focus-visible:bg-surface')} />;`,
      errors: [
        setsLook('text-positive', 'colour'),
        setsLook('text-negative', 'colour'),
        setsLook('focus-visible:bg-surface', 'focus'),
      ],
    },
    {
      name: 'a class handed on through another prop, and a changed design value',
      options: restyleOptions,
      code: `${core} const a = <Button textClassName='text-meta' className='[--text-message:var(--text-message-bar)]' />;`,
      errors: [
        setsLook('text-meta', 'type'),
        setsLook('[--text-message:var(--text-message-bar)]', 'type'),
      ],
    },
    {
      name: 'an excepted part in a look its exception does not name',
      options: restyleOptions,
      code: `${core} const a = <Figure className='p-2' />;`,
      errors: [setsLook('p-2', 'padding', 'Figure')],
    },
  ],
});
