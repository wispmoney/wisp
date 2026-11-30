// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import tsParser from '@typescript-eslint/parser';
import {ESLint, Linter, RuleTester} from 'eslint';
import {fileURLToPath} from 'node:url';

import design from '../../eslint-rules/design.js';

// Each RuleTester case becomes its own Playwright test.
RuleTester.describe = (name: string, body: () => void) => test.describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {ecmaFeatures: {jsx: true}},
  },
});

// RuleTester registers the rule under test as `rule-to-test/<name>`, so this suite's exception names that id.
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
      code: `const a = 'w-[var(--radix-popover-trigger-width)]';`,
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

ruleTester.run('design/bans', design.rules.bans, {
  valid: [
    {
      name: 'an outline for focus',
      code: `const a = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';`,
    },
    {
      name: 'a ring marking a selected state',
      code: `const a = 'data-[state=on]:ring-1 data-[state=on]:ring-primary data-[state=on]:ring-inset';`,
    },
    {name: 'a decorative edge', code: `const a = 'ring-1 ring-inset ring-chart-secondary-edge';`},
    {name: 'a flat background', code: `const a = <div className="bg-card backdrop-opacity-50" />;`},
    {
      name: 'a destructive button with layout and type classes',
      code: `const a = <Button variant="destructive" className="w-full text-body-small text-left" />;`,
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
      name: 'a destructive fill with its label colour',
      code: `const a = <div className="bg-destructive text-destructive-foreground" />;`,
    },
    {
      name: 'a destructive tint with destructive text',
      code: `const a = <p className="bg-destructive/10 text-destructive" />;`,
    },
    {
      name: 'a destructive variant definition with its label colour',
      code: `const v = cva('', {variants: {variant: {destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90'}}});`,
    },
    {
      name: 'a destructive fill and a card surface in different branches',
      code: `const a = <div className={danger ? 'bg-destructive text-destructive-foreground' : 'bg-card text-card-foreground'} />;`,
    },
    {
      name: 'a card surface that turns into a destructive fill in dark mode',
      code: `const a = <div className="bg-card text-card-foreground dark:bg-destructive dark:text-destructive-foreground" />;`,
    },
    {
      name: 'a card surface that turns into a destructive fill in dark mode, across class strings',
      code: `const a = <div className={cn('bg-card text-card-foreground', 'dark:bg-destructive dark:text-destructive-foreground')} />;`,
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
      name: 'a text colour on a destructive fill class',
      code: `const a = <div className={cn('bg-destructive', 'text-muted-foreground')} />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a destructive fill in one class string',
      code: `const a = <div className="bg-destructive text-white" />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour in a destructive variant definition',
      code: `const v = cva('', {variants: {variant: {destructive: 'bg-destructive text-primary hover:bg-destructive/90'}}});`,
      errors: [{messageId: 'destructiveText'}],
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
      name: 'a text colour beside a destructive fill in one branch',
      code: `const a = <div className={cn('text-muted-foreground', danger ? 'bg-destructive' : 'bg-card')} />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a destructive fill in dark mode',
      code: `const a = <div className="bg-card dark:bg-destructive dark:text-primary" />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a base text colour that stays on a dark-mode destructive fill',
      code: `const a = <div className="bg-card text-card-foreground dark:bg-destructive" />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a base text colour that stays on a dark-mode destructive fill, across class strings',
      code: `const a = <div className={cn('bg-card text-card-foreground', 'dark:bg-destructive dark:hover:text-destructive-foreground')} />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a base text colour that stays on a wide dark-mode destructive fill',
      code: `const a = <div className="bg-card text-card-foreground md:dark:bg-destructive dark:hover:text-destructive-foreground" />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a dark-mode destructive fill, across class strings',
      code: `const a = <div className={cn('dark:bg-destructive', 'dark:hover:text-primary')} />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a hover text colour on a destructive fill',
      code: `const a = <div className="bg-destructive text-destructive-foreground hover:text-foreground" />;`,
      errors: [{messageId: 'destructiveText'}],
    },
    {
      name: 'a text colour on a destructive fill in a template',
      code: 'const a = <Button variant="destructive" className={`${wide} text-primary-foreground`} />;',
      errors: [{messageId: 'destructiveText'}],
    },
  ],
});

// Exception comments name the real design/tokens, so this suite loads the plugin they refer to.
const exceptionTester = new RuleTester({
  languageOptions: {parser: tsParser},
  plugins: {design},
});

exceptionTester.run('design/exceptions', design.rules.exceptions, {
  valid: [
    {
      name: 'a one-line exception with a reason',
      code: `// eslint-disable-next-line design/tokens -- recharts needs a real value\nconst a = 1;`,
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

test.describe('the app lint config', () => {
  const eslint = new ESLint({cwd: fileURLToPath(new URL('../..', import.meta.url))});

  async function ruleIds(code: string, filePath: string) {
    const config = (await eslint.calculateConfigForFile(filePath)) as {rules: Linter.RulesRecord};
    const rules = Object.fromEntries(
      Object.entries(config.rules).filter(([id]) => id.startsWith('no-restricted-')),
    );
    const messages = new Linter().verify(
      code,
      [{files: ['**/*.ts'], languageOptions: {parser: tsParser}, rules}],
      filePath,
    );
    return messages.map((message) => message.ruleId);
  }

  test('only the toast-request helper calls toast.promise', async () => {
    const code = `import {toast} from 'sonner';\nexport const a = toast.promise;\n`;
    expect(await ruleIds(code, 'src/utils/toast-request.ts')).not.toContain(
      'no-restricted-properties',
    );
    expect(await ruleIds(code, 'src/utils/api.ts')).toContain('no-restricted-properties');
  });

  test('a test title that says it still holds is refused, however the test is declared', async () => {
    const code = [
      `import {test} from '../fixtures';`,
      `test('still shows the total', () => {});`,
      `test.skip('still shows the total', () => {});`,
      `test.describe.serial('still shows the total', () => {});`,
      'test.describe.only(`still shows the total`, () => {});',
    ].join('\n');
    const ids = await ruleIds(code, 'test/e2e/focus-outlines.spec.ts');
    expect(ids.filter((id) => id === 'no-restricted-syntax')).toHaveLength(4);
  });
});
