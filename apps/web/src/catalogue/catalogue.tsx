import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleQuestionMark,
  CircleSlash2,
  Clock3,
  House,
  Inbox,
  ReceiptText,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Shapes,
  ShoppingBasket,
  SlidersHorizontal,
  SquareCheck,
  Tag,
  TrainFront,
  Wallet,
  X,
} from 'lucide-react';
import {type ComponentProps, Fragment, useLayoutEffect, useRef, useState} from 'react';

import wordmarkDark from '@/assets/brand/wisp-dark.svg';
import wordmarkLight from '@/assets/brand/wisp-light.svg';
import {ChartRoom} from '@/components/charts/plot-frame';
import {Badge} from '@/components/core/badge';
import {BrandSymbol} from '@/components/core/brand-symbol';
import {Button, InlineAction, LinkWords, ListAnchor, TextLink} from '@/components/core/button';
import {ChipLine} from '@/components/core/chip-line';
import {SearchField} from '@/components/core/field';
import {Figure, FigureRoom, MoneyWords} from '@/components/core/figure';
import {FilterChip} from '@/components/core/filter-chip';
import {GroupHeading} from '@/components/core/group-heading';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton, IconLink, PlaceMark} from '@/components/core/icon-button';
import {KeepsRoom} from '@/components/core/keeps-room';
import {LayerHeader} from '@/components/core/layer';
import {BoneOver, LineBone, WordBone, WordsBone} from '@/components/core/line-bone';
import {ListEnd, LoadedListEnd, type NextPages} from '@/components/core/list-end';
import {Mark, MarkBone} from '@/components/core/mark';
import {MessageFrame} from '@/components/core/message-frame';
import {OpenMessage} from '@/components/core/open-message';
import {
  PageColumns,
  PageFrame,
  SideColumn,
  TitleRow,
  UnderTitleRow,
} from '@/components/core/page-columns';
import {LongPageTitle, PageTitle} from '@/components/core/page-title';
import {PreviewRow, PreviewRowBones} from '@/components/core/preview-row';
import {Row, RowLine} from '@/components/core/row';
import {BoneGrid, RowBones, type RowWords} from '@/components/core/row-bones';
import {ScrollArea} from '@/components/core/scroll-area';
import {MessageHeading, SectionHeading} from '@/components/core/section-heading';
import {BarAction, SelectionBar} from '@/components/core/selection-bar';
import {ShareBar, type SharePart} from '@/components/core/share-bar';
import {SidePlace} from '@/components/core/side-place';
import {TitleLine} from '@/components/core/title-line';
import {SmallCents, Total, TotalBone} from '@/components/core/total';
import {UrgentDot} from '@/components/core/urgent-dot';
import {Wordmark} from '@/components/core/wordmark';
import {AppPhoneHeader, PhoneFrameProvider} from '@/components/shared/layout/phone-frame';
import {NavItemContent} from '@/components/shell/nav-item';
import {NAV, NAV_ITEM} from '@/components/shell/nav-look';
import {NavSurface} from '@/components/shell/nav-surface';
import {BankMark} from '@/features/banking/components/bank-mark';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';

import {CalendarParts, DayGrids} from './calendar-parts';
import {ColorChoices} from './color-choices';
import {FormParts} from './form-parts';
import {Interactive} from './interactive';
import {MarkParts} from './marks';
import {Outlines} from './outlines';
import {
  Chapter,
  ForcedWithin,
  LONG_NAME,
  Specimen,
  Specimens,
  Typed,
  UNBROKEN,
  UnknownSections,
} from './parts';
import {PictureChoices} from './picture-choices';
import {PinnedParts} from './pinned-parts';
import {RecurringParts} from './recurring-parts';
import {ReportParts} from './report-parts';
import {SAMPLE_BANK_LOGO} from './sample-logos';
import {FadedLists, ScrolledList} from './scrolled-list';
import {SharedRows} from './shared-rows';
import {SignParts} from './sign-parts';
import {StepParts} from './step-parts';

const DATED_BONES: RowWords = {
  lead: '30 Sep',
  title: 'Example Market',
  detail: '30 Sep · Groceries',
  value: '-€100.00',
  cells: ['Groceries', 'Example account'],
};
const BAR = {
  label: 'Sample selection',
  matching: 1284,
  isAll: false,
  onAll: () => undefined,
  onNone: () => undefined,
  onCancel: () => undefined,
  isFloating: false,
} as const;

const BAR_ACTION = <BarAction icon={<Shapes />}>Category</BarAction>;

const LONG_AMOUNT = '€1,250.50 – €1,234,567.50';
const CHIPS = ['Last 30 days', 'Groceries +2', LONG_NAME, LONG_AMOUNT, 'Largest in first'];
const CHIP_SETTINGS = {};

function KeptRoom() {
  const words = useRef<HTMLSpanElement>(null);
  return (
    <Specimen state='Room kept where a button was'>
      <p data-sample='keeps-room' className='flex w-44 justify-between font-text'>
        <span ref={words} tabIndex={-1} className='outline-none'>
          Added
        </span>
        <KeepsRoom gone returnTo={words}>
          <Button variant='text'>Add</Button>
        </KeepsRoom>
      </p>
    </Specimen>
  );
}

function ChipLineDemo() {
  const chips = useRef<HTMLDivElement>(null);
  return (
    <div data-sample='chip-line'>
      <ChipLine settings={CHIP_SETTINGS} chipsRef={chips}>
        {CHIPS.map((label) => (
          <FilterChip
            key={label}
            label={label}
            name='filter'
            isWhole={label === LONG_AMOUNT}
            onEdit={() => undefined}
            onRemove={() => undefined}
          />
        ))}
      </ChipLine>
    </div>
  );
}

function FloatingBarDemo() {
  const [isShown, setIsShown] = useState(false);
  return (
    <>
      <Button
        data-sample='bar-floating-open'
        variant='soft'
        onClick={() => setIsShown(true)}
        onKeyDown={({key}) => key === 'Escape' && setIsShown(false)}
      >
        Choose rows
      </Button>
      {isShown && (
        <div data-sample='bar-floating'>
          <span className='font-text text-detail text-ink-quiet'>3 rows chosen</span>
          <SelectionBar {...BAR} isFloating selected={3} onCancel={() => setIsShown(false)}>
            {BAR_ACTION}
          </SelectionBar>
        </div>
      )}
    </>
  );
}

const COLOURS = [
  'ink',
  'ink-soft',
  'ink-quiet',
  'ink-faint',
  'paper',
  'surface',
  'rule',
  'action',
  'on-action',
  'tint',
  'row-hover',
  'row-selected',
  'row-selected-hover',
  'row-selected-press',
  'bone',
  'spending',
  'usual',
  'grid',
  'positive',
  'negative',
  'attention',
  'bank-mark-plate',
  'logo-plate',
  'ribbon-hem',
  'ribbon-back',
  'ribbon-turn',
  'ribbon-rose',
  'ribbon-glint',
];

const NEXT_PAGES: NextPages = {
  hasNextPage: true,
  fetchStatus: 'idle',
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  fetchNextPage: () => Promise.resolve(),
};

const COLOUR_VALUES = COLOURS.map((name) => `color-${name}`);

const TEXT_STYLES = [
  ['total', 'font-figure text-total', '€1,879'],
  ['title', 'font-display text-title', 'Transactions'],
  ['access-title', 'font-display text-access-title', 'Log in to Wisp'],
  [
    'access-intro',
    'font-text text-access-intro',
    'Enter the 6-digit code from the email to user@example.com.',
  ],
  ['step-title', 'font-display text-step-title', 'Find your bank'],
  ['heading', 'font-display text-heading', 'Recent transactions'],
  ['subheading', 'font-display text-subheading', 'No matches'],
  ['copy', 'font-text text-copy', 'Spending up to and including 18 June, compared with usual.'],
  ['row', 'font-text text-row', 'Example Shop'],
  ['detail', 'font-text text-detail', 'Groceries · 18 Jun'],
  ['message', 'font-text text-message', "Couldn't undo the change."],
  ['amount', 'font-text text-amount tabular-nums', '−€11.71'],
  ['link', 'font-text text-link', 'See all'],
  ['control', 'font-text text-control', '1 – 18 Jun'],
  ['button', 'font-text text-button', 'Show 6 transactions'],
  ['identity', 'font-display text-identity', 'Example Market'],
  ['group-title', 'font-display text-group-title', 'Yesterday'],
  ['group-value', 'font-text text-group-value tabular-nums', '−€42.10'],
  ['chip', 'font-text text-chip', 'Groceries'],
  ['meta', 'font-text text-meta', '12 transactions · Spent €84.20'],
  ['scope', 'font-text text-scope', 'This month'],
  ['date', 'font-text text-date', '18 Jun'],
  ['code', 'font-text text-code tabular-nums', '123456'],
  ['backup-code', 'font-text text-backup-code', 'ab12c-3de4f'],
  ['cell', 'font-text text-cell', 'Groceries'],
] as const;

const VALUES = [
  'spacing-edge',
  'spacing-control',
  'spacing-link',
  'spacing-input',
  'spacing-row',
  'spacing-mark',
  'spacing-row-gap',
  'spacing-soft-gap',
  'spacing-link-gap',
  'spacing-glyph',
  'spacing-soft-glyph',
  'spacing-focus-offset',
  'focus-width',
  'press-scale',
  'press-opacity',
  'radius-input',
  'radius-action',
  'radius-round',
  'radius-row',
  'radius-focus',
  'shadow-float',
  'transition-duration-press',
  'transition-duration-change',
  'transition-duration-enter',
  'transition-duration-fade-in',
  'transition-duration-fade-out',
  'ease-settle',
];

function useRootValues(names: readonly string[]) {
  const [values, setValues] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const read = () => {
      const style = getComputedStyle(document.documentElement);
      setValues(
        Object.fromEntries(names.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])),
      );
    };
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [names]);
  return values;
}

function ValueList({names}: {names: readonly string[]}) {
  const values = useRootValues(names);
  return (
    <dl className='font-text text-detail'>
      {names.map((name) => (
        <div key={name} className='flex justify-between gap-4 border-b border-rule py-2'>
          <dt className='text-ink'>--{name}</dt>
          <dd className='text-right wrap-anywhere text-ink-quiet'>{values[name]}</dd>
        </div>
      ))}
    </dl>
  );
}

function SaveDemo() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      data-sample='soft-demo'
      variant='soft'
      icon={<Check />}
      busy={busy}
      busyLabel='Saving…'
      onClick={() => {
        setBusy(true);
        setTimeout(() => setBusy(false), 1500);
      }}
    >
      Save
    </Button>
  );
}

function Colours() {
  const values = useRootValues(COLOUR_VALUES);
  return (
    <ul className='grid gap-x-6 font-text text-detail wide:grid-cols-2'>
      {COLOURS.map((name) => (
        <li key={name} className='flex items-center gap-3 border-b border-rule py-2'>
          <span
            data-sample={`colour-${name}`}
            className='size-8 shrink-0 rounded-input border border-rule'
            style={{background: `var(--color-${name})`}}
          />
          <span className='flex-1 text-ink'>{name}</span>
          <span className='text-ink-quiet'>{values[`color-${name}`]}</span>
        </li>
      ))}
    </ul>
  );
}

const SAMPLE_NAV = [
  {label: 'Home', icon: House, badge: null, force: undefined, sample: 'nav-current'},
  {
    label: 'Transactions',
    icon: ReceiptText,
    badge: {count: 120, label: '120 uncategorized'},
    force: 'hover',
    sample: 'nav-hover',
  },
  {label: 'Trends', icon: ChartNoAxesCombined, badge: null, force: undefined, sample: 'nav-item'},
  {label: 'Upcoming', icon: CalendarDays, badge: null, force: 'focus', sample: 'nav-focus'},
  {
    label: 'Accounts',
    icon: Wallet,
    badge: null,
    force: undefined,
    sample: undefined,
  },
];

function FigurePair({
  sample,
  figures,
}: {
  sample: 'figure-pair' | 'figure-pair-wrapped';
  figures: string[];
}) {
  const longest = longestOf(figures.map((text) => ({text})));
  return (
    <FigureRoom as='pair' longest={longest} data-sample={sample}>
      {figures.map((text) => (
        <div key={text}>
          <Figure size='stat' longest={longest}>
            {text}
          </Figure>
        </div>
      ))}
    </FigureRoom>
  );
}

const FIGURE_SIZES: Record<ComponentProps<typeof Figure>['size'], string> = {
  total: 'Total',
  'side-total': 'Total in the side column',
  figure: 'Figure of a transaction',
  'step-count': 'Payment asked about in a step',
  portfolio: 'Portfolio',
  stat: 'Stat',
  amount: 'Amount of a row',
  meta: 'Line above a list',
  control: 'Row of a control',
  delta: 'Comparison',
  link: 'Link',
  detail: 'Detail',
  'table-cell': 'Cell of a chart table',
};
const LONG_FIGURE = '−€123,456,789.12';

function FigureSizes() {
  return (Object.keys(FIGURE_SIZES) as (keyof typeof FIGURE_SIZES)[]).map((size) => (
    <Specimen key={size} state={`${FIGURE_SIZES[size]}, at rest and fitted`}>
      {(
        [
          ['', '€12.50', 'w-60'],
          ['-fitted', LONG_FIGURE, 'w-28'],
        ] as const
      ).map(([state, text, width]) => (
        <div key={state} className={cn('@container font-text', width)}>
          <Figure data-sample={`figure-${size}${state}`} size={size} longest={{text}}>
            {text}
          </Figure>
        </div>
      ))}
    </Specimen>
  ));
}

function FigureLine({sample, text}: {sample: 'figure-line' | 'figure-line-wrapped'; text: string}) {
  return (
    <div data-sample={sample} className='flex flex-wrap items-center gap-x-3'>
      <FigureRoom longest={{text}}>
        <Figure size='stat' longest={{text}}>
          {text}
        </Figure>
      </FigureRoom>
      <span className='w-20 font-text text-detail'>Beside it</span>
    </div>
  );
}

function FigureColumn({
  sample,
  text,
}: {
  sample: 'figure-column' | 'figure-column-wide';
  text: string;
}) {
  return (
    <FigureRoom as='column' longest={{text}} data-sample={sample}>
      <div className='grid grid-cols-[minmax(0,1fr)_max(var(--spacing-amount-narrow),var(--figure-column))] font-text'>
        <span>Merchant</span>
        <span className='text-right text-amount'>{text}</span>
      </div>
    </FigureRoom>
  );
}

const SHARES: SharePart[] = [
  {key: 'housing', size: 600, tone: 'var(--color-category-housing)'},
  {key: 'none', size: 0, tone: 'var(--color-category-transportation)'},
  {key: 'groceries', size: 300, tone: 'var(--color-category-groceries)'},
  {key: 'uncategorized', size: 100},
];

export function Catalogue() {
  const dark = document.documentElement.classList.contains('dark');
  return (
    <div className='min-h-dvh bg-paper px-edge pb-16 text-copy text-ink'>
      <header className='flex min-h-17 items-center justify-between gap-4'>
        <h1 className='font-display text-title'>Catalogue</h1>
        <a
          href={dark ? '?theme=light' : '?theme=dark'}
          className='hit-area -mx-3 inline-flex min-h-link press items-center rounded-focus px-3 font-text text-link text-action focus-inside'
        >
          {dark ? 'Light theme' : 'Dark theme'}
        </a>
      </header>

      <Chapter id='colour' title='Colour'>
        <Colours />
      </Chapter>

      <Chapter id='type' title='Type'>
        <ul>
          {TEXT_STYLES.map(([name, className, sample]) => (
            <li key={name} className='flex flex-col gap-1 border-b border-rule py-3'>
              <span className='font-text text-detail text-ink-quiet'>{name}</span>
              <span data-sample={`text-${name}`} className={className}>
                {sample}
              </span>
            </li>
          ))}
        </ul>
      </Chapter>

      <Chapter id='wordmark' title='Logo'>
        <Specimens>
          {(['note', 'link', 'way', 'message'] as const).map((size) => (
            <Specimen
              key={size}
              state={
                {
                  note: 'Beside a note',
                  link: 'In a link',
                  way: 'Where payments arrive',
                  message: 'Above a message',
                }[size]
              }
            >
              <span className='flex w-fit' data-sample={`symbol-${size}`}>
                <BrandSymbol size={size} />
              </span>
            </Specimen>
          ))}
          <Specimen state='Link to Home'>
            <span className='flex' data-sample='wordmark-link'>
              <Wordmark />
            </span>
          </Specimen>
          <Specimen state='Compact on a phone'>
            <span className='flex' data-sample='wordmark-compact'>
              <Wordmark size='compact' />
            </span>
          </Specimen>
          {(['focus', 'press'] as const).map((force) => (
            <Specimen key={force} state={{focus: 'Focus', press: 'Pressed'}[force]}>
              <span className='flex'>
                <Wordmark data-sample={`wordmark-link-${force}`} data-force={force} />
              </span>
            </Specimen>
          ))}
        </Specimens>
      </Chapter>

      <Chapter id='values' title='Space, corners, depth and motion'>
        <ValueList names={VALUES} />
        <div className='mt-6 h-16 rounded-input bg-paper shadow-float' aria-hidden />
      </Chapter>

      <Chapter id='total' title='Totals and headings'>
        <Specimens>
          <Specimen state='Amount'>
            <span data-sample='total'>
              <Total amount={1879.13} currency='EUR' />
            </span>
          </Specimen>
          <Specimen state='Its cents, in a line that sets the size'>
            <span data-sample='small-cents' className='font-text text-copy text-ink'>
              <SmallCents amount={1879.13} currency='EUR' />
            </span>
          </Specimen>
          <Specimen state='Large amount'>
            <Total amount={1234567.89} currency='EUR' />
          </Specimen>
          <Specimen state='Large amount in a narrow place'>
            <div data-sample='total-fitted' className='@container w-40'>
              <Total amount={1234567.89} currency='EUR' />
            </div>
          </Specimen>
          <Specimen state='Unknown'>
            <Total amount={null} currency='EUR' />
          </Specimen>
          <Specimen state='Two figures side by side'>
            <div className='@container w-72'>
              <FigurePair sample='figure-pair' figures={['€2,826.01', '−€11.71']} />
            </div>
          </Specimen>
          <Specimen state='Two figures under each other'>
            <div className='@container w-44'>
              <FigurePair
                sample='figure-pair-wrapped'
                figures={['€123,456,789.12', '−€123,456,789.12']}
              />
            </div>
          </Specimen>
          <FigureSizes />
          <Specimen state='Figure beside something'>
            <div className='w-60'>
              <FigureLine sample='figure-line' text='€12.50' />
            </div>
          </Specimen>
          <Specimen state='Figure on its own line'>
            <div className='w-44'>
              <FigureLine sample='figure-line-wrapped' text={LONG_FIGURE} />
            </div>
          </Specimen>
          <Specimen state='Column as wide as its longest amount'>
            <div className='max-w-80'>
              <FigureColumn sample='figure-column' text='€12.50' />
              <FigureColumn sample='figure-column-wide' text={LONG_FIGURE} />
            </div>
          </Specimen>
          <Specimen state='Amount within a sentence, at rest and fitted'>
            <p data-sample='money-words' className='@container w-60 font-text text-link'>
              <MoneyWords size='link'>€12.50 more than usual</MoneyWords>
            </p>
            <p data-sample='money-words-fitted' className='@container w-28 font-text text-link'>
              <MoneyWords size='link'>{`${LONG_FIGURE} more than usual`}</MoneyWords>
            </p>
          </Specimen>
          <Specimen state='Room held for longer text'>
            <div data-sample='hold-room' className='w-44 font-text'>
              <HoldRoom room={[LONG_NAME]}>
                <p>Short text</p>
              </HoldRoom>
            </div>
          </Specimen>
          <Specimen state='Room held for longer words, within a line of text'>
            <p data-sample='hold-room-text' className='w-44 font-text'>
              <HoldRoom as='text' room={[LONG_NAME]}>
                Short text
              </HoldRoom>
            </p>
          </Specimen>
          <KeptRoom />
          <Specimen state='Room held for longer text, at the end of a line'>
            <div data-sample='hold-room-end' className='flex w-80 max-w-full font-text'>
              <HoldRoom align='end' room={['The longest month']}>
                <p>May</p>
              </HoldRoom>
            </div>
          </Specimen>
          <Specimen state='Focus on a part that scrolls'>
            <ForcedWithin data-sample='scroll-focus' force='focus' parts='[data-id$="viewport"]'>
              <ScrollArea label='Long name' className='h-20 rounded-focus'>
                <p className='p-3 font-text'>{LONG_NAME.repeat(4)}</p>
              </ScrollArea>
            </ForcedWithin>
          </Specimen>
          <Specimen state='Page title'>
            <div data-sample='page-title'>
              <PageTitle>Transactions</PageTitle>
            </div>
            <div data-sample='page-title-second'>
              <PageTitle as='h2'>Security</PageTitle>
            </div>
            <div data-sample='page-title-beside-sign' className='@container w-32'>
              <PageTitle besideSign>Accounts</PageTitle>
            </div>
            <div data-sample='page-title-long' className='flex w-56'>
              <LongPageTitle>Housing and utilities</LongPageTitle>
            </div>
          </Specimen>
          <Specimen state='Section heading'>
            <div data-sample='section-heading'>
              <SectionHeading
                title='Recent transactions'
                action={
                  <Button variant='text' trailingIcon={<ChevronRight />}>
                    See all
                  </Button>
                }
              />
            </div>
          </Specimen>
          <Specimen state='Section heading whose action takes a line of its own'>
            <div data-sample='section-heading-action-below' className='max-w-52'>
              <SectionHeading
                title='Transactions'
                action={
                  <Button variant='text' trailingIcon={<ChevronRight />}>
                    Open in Transactions
                  </Button>
                }
              />
            </div>
          </Specimen>
          <Specimen state='Section heading with a note, and where the note takes a line of its own'>
            <div className='flex flex-col'>
              {(
                [
                  ['section-heading-note', 'max-w-100'],
                  ['section-heading-note-below', 'max-w-52'],
                ] as const
              ).map(([sample, width]) => (
                <div key={sample} data-sample={sample} className={width}>
                  <SectionHeading title='Up to 10 Jun' note='Nothing that day' />
                </div>
              ))}
              <div data-sample='section-heading-note-action' className='max-w-64'>
                <SectionHeading
                  title='Up to 10 Jun'
                  note='Nothing that day'
                  action={
                    <Button variant='text' trailingIcon={<ChevronRight />}>
                      All
                    </Button>
                  }
                />
              </div>
            </div>
          </Specimen>
          <Specimen state='Bar of shares: whole, up to a day, one share, nothing yet'>
            <div className='flex w-60 flex-col gap-3'>
              {(
                [
                  ['share-bar', 1, SHARES],
                  ['share-bar-part', 0.5, SHARES],
                  ['share-bar-one', 1, SHARES.slice(0, 1)],
                  ['share-bar-empty', 0, []],
                ] as const
              ).map(([sample, filled, parts]) => (
                <div key={sample} data-sample={sample}>
                  <ShareBar filled={filled} parts={[...parts]} />
                </div>
              ))}
            </div>
          </Specimen>
          <Specimen state='Heading of a message'>
            <div data-sample='message-heading'>
              <MessageHeading title='Your data is on its way' />
            </div>
          </Specimen>
          <Specimen state='Long heading'>
            <div data-sample='section-heading-long'>
              <SectionHeading title={LONG_NAME} />
            </div>
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='buttons' title='Buttons'>
        <h3 className='pb-3 font-text text-row'>Primary</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='primary'>Show 6 transactions</Button>
          </Specimen>
          <Specimen state='Hover'>
            <Button data-sample='primary-hover' data-force='hover'>
              Show 6 transactions
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='primary-focus' data-force='focus'>
              Show 6 transactions
            </Button>
          </Specimen>
          <Specimen state='Pressed'>
            <Button data-sample='primary-press' data-force='press'>
              Show 6 transactions
            </Button>
          </Specimen>
          <Specimen state='Disabled'>
            <Button data-sample='primary-disabled' disabled>
              Show 6 transactions
            </Button>
          </Specimen>
          <Specimen state='Locked, keeps the focus'>
            <Button locked data-sample='primary-locked'>
              Show 6 transactions
            </Button>
          </Specimen>
          <Specimen state='Long label in a narrow place, a count, and why it is off'>
            <div className='@container flex w-60 flex-col gap-2'>
              <Button data-sample='primary-long' labelLook='long'>
                Change 6 transactions
              </Button>
              <Button data-sample='primary-count' labelLook='count'>
                Show 6 transactions
              </Button>
              <Button data-sample='primary-why-off' whyOff='Connect to save' failed>
                Change 6 transactions
              </Button>
              <div className='flex flex-wrap gap-2'>
                <Button
                  data-sample='primary-why-off-content'
                  width='content'
                  whyOff='Opening soon'
                  icon={<Clock3 />}
                >
                  Sign up free
                </Button>
                <Button
                  data-sample='primary-why-off-compact'
                  width='content'
                  size='compact'
                  whyOff='Opening soon'
                  icon={<Clock3 />}
                >
                  Sign up free
                </Button>
              </div>
            </div>
          </Specimen>
          <Specimen state='Waiting'>
            <form>
              <Button
                data-sample='primary-busy'
                type='submit'
                icon={<Check />}
                busy
                busyLabel='Saving…'
              >
                Save
              </Button>
            </form>
          </Specimen>
          <Specimen state='Waiting, pointed at and pressed'>
            <Button data-sample='primary-busy-press' data-force='hover press' busy>
              Saving…
            </Button>
          </Specimen>
          <Specimen state='Failed'>
            <Button data-sample='primary-failed' icon={<RotateCcw />}>
              {"Couldn't save · Try again"}
            </Button>
          </Specimen>
          <Specimen state='Long label'>
            <Button>Change 1,248 transactions from Groceries to Eating out and similar</Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Negative</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='negative' variant='negative'>
              Delete account
            </Button>
          </Specimen>
          <Specimen state='Hover'>
            <Button data-sample='negative-hover' data-force='hover' variant='negative'>
              Delete account
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='negative-focus' data-force='focus' variant='negative'>
              Delete account
            </Button>
          </Specimen>
          <Specimen state='Focus inside a part that draws its outlines inside'>
            <div className='flex flex-col gap-3 focus-inside'>
              <Button data-sample='primary-focus-outside' data-force='focus'>
                Save changes
              </Button>
              <Button data-sample='negative-focus-outside' data-force='focus' variant='negative'>
                Delete account
              </Button>
            </div>
          </Specimen>
          <Specimen state='Pressed'>
            <Button data-sample='negative-press' data-force='press' variant='negative'>
              Delete account
            </Button>
          </Specimen>
          <Specimen state='Locked, keeps the focus'>
            <Button locked data-sample='negative-locked' variant='negative'>
              Delete account
            </Button>
          </Specimen>
          <Specimen state='Disabled'>
            <Button data-sample='negative-disabled' disabled variant='negative'>
              Delete account
            </Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Quiet, the other answer of a question</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='quiet' variant='quiet'>
              Cancel
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='quiet-focus' data-force='focus' variant='quiet'>
              Cancel
            </Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Soft</h3>
        <Specimens>
          <Specimen state='Locked, keeps the focus'>
            <Button locked data-sample='soft-locked' variant='soft'>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='Default'>
            <Button data-sample='soft' variant='soft' trailingIcon={<ChevronDown />}>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='A period, on phones without a fill or an arrow'>
            <Button data-sample='period' variant='period' trailingIcon={<ChevronDown />}>
              Dec 2026
            </Button>
          </Specimen>
          <Specimen state='Hover'>
            <Button data-sample='soft-hover' data-force='hover' variant='soft'>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='soft-focus' data-force='focus' variant='soft'>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='Pressed'>
            <Button data-sample='soft-press' data-force='press' variant='soft'>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='Disabled'>
            <Button disabled variant='soft'>
              1 – 18 Jun
            </Button>
          </Specimen>
          <Specimen state='Press to wait'>
            <SaveDemo />
          </Specimen>
          <Specimen state='Waiting'>
            <Button data-sample='soft-busy' busy variant='soft'>
              Updating
            </Button>
          </Specimen>
          <Specimen state='Failed, and shorter than before'>
            <Button data-sample='soft-failed' failed variant='soft'>
              Reconnect
            </Button>
          </Specimen>
          <Specimen state='With icon'>
            <Button variant='soft' icon={<SlidersHorizontal />}>
              Filters
            </Button>
          </Specimen>
          <Specimen state='Long label'>
            <Button variant='soft'>1 December 2026 – 31 December 2026, every account</Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Text link</h3>
        <Specimens>
          <Specimen state='Default'>
            <TextLink data-sample='link-text' to='/' trailingIcon={<ArrowRight aria-hidden />}>
              Merchant history
            </TextLink>
          </Specimen>
          <Specimen state='With an icon in front'>
            <TextLink data-sample='link-text-icon' to='/' icon={<ReceiptText aria-hidden />}>
              See 12 transactions
            </TextLink>
          </Specimen>
          <Specimen state='Hover'>
            <TextLink
              data-sample='link-text-hover'
              data-force='hover'
              to='/'
              trailingIcon={<ArrowRight aria-hidden />}
            >
              Merchant history
            </TextLink>
          </Specimen>
          <Specimen state='Focus'>
            <TextLink data-sample='link-text-focus' data-force='focus' to='/'>
              Merchant history
            </TextLink>
          </Specimen>
          <Specimen state='Pressed'>
            <TextLink data-force='press' to='/'>
              Merchant history
            </TextLink>
          </Specimen>
          <Specimen state='Quiet, beside others: default, hover, focus, and the page you are on'>
            <div className='flex flex-wrap gap-x-6 gap-y-3'>
              <TextLink look='quiet' data-sample='link-quiet' to='/privacy'>
                Privacy notice
              </TextLink>
              <TextLink
                look='quiet'
                data-sample='link-quiet-hover'
                data-force='hover'
                to='/privacy'
              >
                What it costs
              </TextLink>
              <TextLink
                look='quiet'
                data-sample='link-quiet-focus'
                data-force='focus'
                to='/privacy'
              >
                What Wisp stores
              </TextLink>
              <TextLink look='quiet' data-sample='link-quiet-current' aria-current='page' to='/'>
                Contact support
              </TextLink>
            </div>
          </Specimen>
          <Specimen state='In a list of sections: default, hover, focus'>
            <div className='flex flex-col gap-3'>
              <ListAnchor data-sample='link-list' href='#stores'>
                What Wisp stores
              </ListAnchor>
              <ListAnchor data-sample='link-list-hover' data-force='hover' href='#uses'>
                Why Wisp uses your data
              </ListAnchor>
              <ListAnchor data-sample='link-list-focus' data-force='focus' href='#stays'>
                How long data stays
              </ListAnchor>
            </div>
          </Specimen>
          <Specimen state='Its words alone, as they hold the room of a link'>
            <span data-sample='link-words' className='text-link'>
              <LinkWords trailingIcon={<ArrowRight aria-hidden className='size-4' />}>
                Merchant history
              </LinkWords>
            </span>
          </Specimen>
          <Specimen state='On two lines, its arrow after the last word'>
            <div className='w-28'>
              <TextLink
                data-sample='link-text-wrapped'
                to='/'
                trailingIcon={<ArrowRight aria-hidden />}
              >
                On 18 June: €1,109.09
              </TextLink>
            </div>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Text</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='text' variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Hover'>
            <Button data-sample='text-hover' data-force='hover' variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='text-focus' data-force='focus' variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Pressed'>
            <Button data-force='press' variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Disabled'>
            <Button data-sample='text-disabled' disabled variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Quiet'>
            <Button data-sample='text-quiet' variant='text' tone='quiet'>
              Select
            </Button>
          </Specimen>
          <Specimen state='As tall as a filled button, to change places with it'>
            <Button data-sample='text-filled-height' variant='text' height='filled'>
              Choose file
            </Button>
          </Specimen>
          <Specimen state='Failed'>
            <Button data-sample='text-negative' variant='text' tone='negative'>
              Couldn&apos;t load them. Try again
            </Button>
          </Specimen>
          <Specimen state='In ink'>
            <Button data-sample='text-ink' variant='text' tone='ink'>
              Select
            </Button>
          </Specimen>
          <Specimen state='In ink, locked'>
            <Button data-sample='text-ink-locked' variant='text' tone='ink' locked>
              Select
            </Button>
          </Specimen>
          <Specimen state='Between words'>
            <p className='font-text text-control'>
              less than{' '}
              <Button data-sample='text-words' variant='text' bleeds='words'>
                last month
              </Button>{' '}
              so far
            </p>
          </Specimen>
          <Specimen state="Can't be pressed yet">
            <Button data-sample='text-waiting' aria-disabled variant='text'>
              Select
            </Button>
          </Specimen>
          <Specimen state='Waiting'>
            <Button data-sample='text-busy' busy variant='text'>
              Loading more
            </Button>
          </Specimen>
          <Specimen state='Waiting, with a label'>
            <Button data-sample='text-busy-label' busy busyLabel='Loading…' variant='text'>
              Load more
            </Button>
          </Specimen>
          <Specimen state='Waiting, from its middle'>
            <Button
              data-sample='text-busy-middle'
              busy
              busyLabel='Trying again…'
              waitsAt='middle'
              icon={<RotateCcw />}
              variant='text'
            >
              Try again
            </Button>
          </Specimen>
          <Specimen state='Waiting, from its start'>
            <Button
              data-sample='text-busy-start'
              busy
              busyLabel='Trying again…'
              waitsAt='start'
              icon={<RotateCcw />}
              variant='text'
            >
              Try again
            </Button>
          </Specimen>
          <Specimen state='Waiting, empty label'>
            <Button data-sample='text-busy-blank' busy busyLabel='' variant='text'>
              Load more
            </Button>
          </Specimen>
          <Specimen state='With icon'>
            <Button variant='text' trailingIcon={<ChevronRight />}>
              See all
            </Button>
          </Specimen>
          <Specimen state='Long label'>
            <Button variant='text'>Clear the search and every filter on this page</Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Note</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='note' variant='note' trailingIcon={<CircleQuestionMark />}>
              5 payments · Next 30 days
            </Button>
          </Specimen>
          <Specimen state='Hover'>
            <Button data-sample='note-hover' data-force='hover' variant='note'>
              5 payments · Next 30 days
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='note-focus' data-force='focus' variant='note'>
              5 payments · Next 30 days
            </Button>
          </Specimen>
          <Specimen state='Pressed'>
            <Button data-sample='note-press' data-force='press' variant='note'>
              5 payments · Next 30 days
            </Button>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Inside a sentence</h3>
        <Specimens>
          <Specimen state='Button that reads as a link'>
            <p className='font-text text-copy text-ink'>
              Wrong address?{' '}
              <Button data-sample='button-sentence' variant='sentence'>
                Sign up again
              </Button>
            </p>
          </Specimen>
          <Specimen state='Button after a sentence'>
            <p className='font-text text-copy text-ink'>
              Not everything is up to date.{' '}
              <Button data-sample='button-inline' variant='inline'>
                Try again
              </Button>
            </p>
          </Specimen>
          <Specimen state='Default'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline'>Try again</InlineAction>
            </p>
          </Specimen>
          <Specimen state='Hover'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline-hover' data-force='hover'>
                Try again
              </InlineAction>
            </p>
          </Specimen>
          <Specimen state='Focus'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline-focus' data-force='focus'>
                Try again
              </InlineAction>
            </p>
          </Specimen>
          <Specimen state='Pressed'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-force='press'>Try again</InlineAction>
            </p>
          </Specimen>
          <Specimen state='Disabled'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline-disabled' disabled>
                Try again
              </InlineAction>
            </p>
          </Specimen>
          <Specimen state="Can't be pressed yet">
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline-waiting' aria-disabled>
                Try again
              </InlineAction>
            </p>
          </Specimen>
          <Specimen state='Waiting'>
            <p className='font-text text-message text-ink-soft'>
              Not everything is up to date.
              <InlineAction data-sample='inline-busy' busy>
                Try again
              </InlineAction>
            </p>
          </Specimen>
        </Specimens>

        <h3 className='pt-8 pb-3 font-text text-row'>Header</h3>
        <Specimens>
          <Specimen state='Default'>
            <Button data-sample='header' variant='header'>
              Undo
            </Button>
          </Specimen>
          <Specimen state='Disabled'>
            <Button data-sample='header-disabled' disabled variant='header'>
              Undo
            </Button>
          </Specimen>
          <Specimen state="Can't be pressed yet">
            <Button data-sample='header-waiting' aria-disabled variant='header'>
              Undo
            </Button>
          </Specimen>
          <Specimen state='Focus'>
            <Button data-sample='header-focus' data-force='focus' variant='header'>
              Undo
            </Button>
          </Specimen>
          <Specimen state='What it opens is open'>
            <Button data-sample='header-expanded' aria-expanded variant='header'>
              All recurring
            </Button>
          </Specimen>
          <Specimen state='Waiting'>
            <Button data-sample='header-busy' busy variant='header'>
              Undo
            </Button>
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='icon-buttons' title='Icon buttons'>
        <Specimens>
          <Specimen state='Default'>
            <IconButton data-sample='icon' label='Search' icon={<Search />} />
          </Specimen>
          <Specimen state='Hover'>
            <IconButton
              data-sample='icon-hover'
              data-force='hover'
              label='Search'
              icon={<Search />}
            />
          </Specimen>
          <Specimen state='Focus'>
            <IconButton data-sample='icon-focus' data-force='focus' label='Close' icon={<X />} />
          </Specimen>
          <Specimen state='Pressed'>
            <IconButton data-sample='icon-press' data-force='press' label='Close' icon={<X />} />
          </Specimen>
          <Specimen state='Disabled'>
            <IconButton disabled data-sample='icon-disabled' label='Close' icon={<X />} />
          </Specimen>
          <Specimen state='On its own fill'>
            <IconButton data-sample='icon-soft' variant='soft' label='Move up' icon={<ArrowUp />} />
          </Specimen>
          <Specimen state='Beside a period, quieter on phones'>
            <IconButton
              data-sample='icon-step'
              variant='step'
              label='Previous month'
              icon={<ChevronLeft />}
            />
          </Specimen>
          <Specimen state='With a choice behind it'>
            <IconButton
              data-sample='icon-chosen'
              variant='chosen'
              label='Filter by account, 2 chosen'
              icon={<SlidersHorizontal />}
            />
          </Specimen>
          <Specimen state='In the ink colour'>
            <IconButton data-sample='icon-inverse' variant='inverse' label='Close' icon={<X />} />
          </Specimen>
          <Specimen state='Locked, keeps the focus'>
            <IconButton locked data-sample='icon-locked' label='Next' icon={<ChevronRight />} />
          </Specimen>
          <Specimen state='Link, hover, focus and pressed'>
            <div className='flex gap-2'>
              {(['hover', 'focus', 'press'] as const).map((force) => (
                <IconLink
                  key={force}
                  data-sample={`icon-link-${force}`}
                  data-force={force}
                  to='/'
                  label='Accounts'
                  icon={<Wallet aria-hidden />}
                />
              ))}
            </div>
          </Specimen>
          <Specimen state='Link, on its own fill'>
            <IconLink
              data-sample='icon-link-soft'
              variant='soft'
              to='/'
              label='Back to Trends'
              icon={<ArrowLeft />}
            />
          </Specimen>
          <Specimen state='Link'>
            <IconLink
              data-sample='icon-link'
              to='/'
              label='Accounts'
              icon={<Wallet aria-hidden />}
            />
          </Specimen>
          <Specimen state='With a mark'>
            <IconButton
              data-sample='icon-marked'
              label='To do, 3 open, 1 urgent'
              icon={<SquareCheck aria-hidden />}
              mark={<UrgentDot tone='negative' data-sample='icon-mark' />}
            />
          </Specimen>
          <Specimen state='With a milder mark'>
            <IconButton
              label='To do, 1 open, 1 urgent'
              icon={<SquareCheck aria-hidden />}
              mark={<UrgentDot tone='attention' data-sample='icon-mark-attention' />}
            />
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='badges' title='Badges'>
        <Specimens>
          <Specimen state='Action'>
            <Badge data-sample='badge'>12 uncategorized</Badge>
          </Specimen>
          <Specimen state='Neutral'>
            <Badge data-sample='badge-neutral' tone='neutral'>
              Hidden
            </Badge>
          </Specimen>
          <Specimen state='Count'>
            <Badge>3</Badge>
          </Specimen>
          <Specimen state='Count on an icon'>
            <Badge data-sample='badge-count' tone='solid' size='count'>
              99+
            </Badge>
          </Specimen>
          <Specimen state='Long text'>
            <Badge tone='neutral'>{UNBROKEN}</Badge>
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='navigation' title='Navigation'>
        <Specimens>
          {(['nav', 'nav-small'] as const).map((sample) => {
            const isSmall = sample === 'nav-small';
            return (
              <Specimen
                key={sample}
                state={
                  isSmall
                    ? 'Dock while the page scrolls down, full size with reduced motion'
                    : 'Dock below 1000 px, top bar from 1000 px'
                }
              >
                <div className='max-wide:-mx-edge'>
                  <nav
                    aria-label={isSmall ? 'Sample small navigation' : 'Sample navigation'}
                    data-sample={sample}
                    data-small={isSmall ? '' : undefined}
                    className={cn(NAV, 'relative! bottom-auto! wide:h-mast')}
                  >
                    <NavSurface current={0} />
                    {SAMPLE_NAV.map(({label, icon, badge, force, sample: part}, index) => (
                      <a
                        key={label}
                        href='#navigation'
                        data-sample={isSmall ? undefined : part}
                        data-force={isSmall ? undefined : force}
                        aria-current={index === 0 ? 'page' : undefined}
                        className={cn(NAV_ITEM, label === 'Accounts' && 'max-wide:hidden')}
                      >
                        <NavItemContent
                          icon={icon}
                          label={label}
                          badge={badge}
                          current={index === 0}
                        />
                      </a>
                    ))}
                  </nav>
                </div>
              </Specimen>
            );
          })}
          <Specimen state='Pressed item'>
            <nav
              aria-label='Sample pressed navigation'
              className={cn(NAV, 'relative! bottom-auto! wide:h-mast')}
            >
              <NavSurface current={-1} />
              <a href='#navigation' data-sample='nav-press' data-force='press' className={NAV_ITEM}>
                <NavItemContent icon={House} label='Home' badge={null} current={false} />
              </a>
            </nav>
          </Specimen>
          <Specimen state='Settings button'>
            <div className='flex gap-4'>
              {(
                [
                  ['settings', ''],
                  ['settings-focus', 'focus'],
                  ['settings-press', 'press'],
                  ['settings-current', 'current'],
                ] as const
              ).map(([name, state]) => (
                <IconLink
                  key={name}
                  variant='place'
                  label='Settings'
                  icon={<Settings aria-hidden />}
                  mark={<PlaceMark />}
                  to='/settings'
                  data-sample={name}
                  data-force={state}
                  aria-current={state === 'current' ? 'page' : undefined}
                />
              ))}
            </div>
          </Specimen>
          <Specimen state='Wordmark'>
            <img
              data-sample='wordmark'
              src={dark ? wordmarkDark : wordmarkLight}
              alt='Wisp'
              className='h-wordmark w-auto'
            />
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='page-messages' title='Messages in a page'>
        <Specimens>
          <Specimen state='On its way'>
            <OpenMessage
              data-sample='page-message'
              titleOpenerName='example-title'
              icon={<Clock3 aria-hidden />}
              title='No transactions from Example Bank yet'
              detail='The bank limits syncing. Wisp keeps trying.'
            />
          </Specimen>
          <Specimen state='Failed'>
            <OpenMessage
              kind='failure'
              data-sample='page-message-failure'
              title="Couldn't get transactions from Example Bank"
              detail='Wisp keeps trying.'
            />
          </Specimen>
          <Specimen state='Warning'>
            <OpenMessage
              kind='warning'
              data-sample='page-message-warning'
              title='Money was still taken'
              detail='You cancelled this on 1 Oct. Since then you paid €14.99 on 3 Oct.'
              action={
                <span className='flex flex-wrap gap-x-6'>
                  <Button variant='text'>It was the last one</Button>
                  <Button variant='text'>It goes on after all</Button>
                </span>
              }
            />
          </Specimen>
          <Specimen state='With an action'>
            <OpenMessage
              data-sample='page-message-action'
              icon={<Clock3 aria-hidden />}
              title='Install Wisp on this phone'
              action={<Button variant='text'>Install</Button>}
            />
          </Specimen>
          <Specimen state='Can be closed'>
            <OpenMessage
              data-sample='page-message-closable'
              icon={<Clock3 aria-hidden />}
              title='12 transactions wait for a category'
              detail='Until then they count as uncategorized.'
              action={<Button variant='soft'>Show</Button>}
              onClose={() => undefined}
            />
          </Specimen>
          <Specimen state='With a list'>
            <OpenMessage
              data-sample='page-message-list'
              icon={<Clock3 aria-hidden />}
              title='No statement for some days'
              detail='Their transactions are missing.'
              action={<Button variant='text'>Import a statement</Button>}
            >
              <ul>
                <li>
                  <RowLine look='wrapped' title='2 – 10 Mar' value='-€75.00' />
                </li>
              </ul>
            </OpenMessage>
          </Specimen>
          <Specimen state='Frames'>
            <div className='flex flex-col gap-3'>
              <MessageFrame
                kind='info'
                look='line'
                data-sample='message-line'
                aria-label='Main currency'
                onClose={() => undefined}
              >
                <p>Totals are in EUR.</p>
              </MessageFrame>
              <MessageFrame
                kind='warning'
                look='row'
                data-sample='message-warning'
                aria-label='A warning'
              >
                <p>A warning about your money</p>
              </MessageFrame>
              <MessageFrame kind='failure' data-sample='message-failure' aria-label='A failure'>
                <p>A failure at your bank</p>
              </MessageFrame>
            </div>
          </Specimen>
          <Specimen state='Long text'>
            <OpenMessage
              kind='failure'
              data-sample='page-message-long'
              title={LONG_NAME}
              detail={UNBROKEN}
              action={<Button variant='text'>Reconnect</Button>}
              onClose={() => undefined}
            />
          </Specimen>
        </Specimens>
      </Chapter>

      <MarkParts />

      <Chapter id='rows' title='Rows'>
        <div className='grid gap-x-12 wide:grid-cols-2'>
          <Specimen state='Default'>
            <Row
              data-sample='row'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Hover'>
            <Row
              data-sample='row-hover'
              data-force='hover'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Focus'>
            <Row
              data-sample='row-focus'
              data-force='focus'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Pressed'>
            <Row
              data-sample='row-press'
              data-force='hover press'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Disabled'>
            <Row
              data-sample='row-disabled'
              disabled
              data-force='hover'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Open, disabled'>
            <Row
              data-sample='row-disabled-open'
              selected
              disabled
              data-force='hover'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Open'>
            <Row
              data-sample='row-selected'
              selected
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Open, hover'>
            <Row
              data-sample='row-selected-hover'
              data-force='hover'
              selected
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Open, pressed'>
            <Row
              data-sample='row-selected-press'
              data-force='hover press'
              selected
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Money in, toned mark'>
            <Row
              data-sample='row-incoming'
              leading={
                <Mark data-sample='mark-tone' tone='var(--color-positive)' icon={<Inbox />} />
              }
              title='Example Employer'
              detail='Income · 25 Jun'
              value='+€2,826.01'
              incoming
            />
          </Specimen>
          <Specimen state='No second line'>
            <Row leading={<Mark icon={<TrainFront />} />} title='City Transit' value='−€3.44' />
          </Specimen>
          <Specimen state='Long text'>
            <Row
              data-sample='row-long'
              leading={<Mark icon={<ShoppingBasket />} />}
              title={LONG_NAME}
              detail={UNBROKEN}
              value='−€1,234,567.89'
            />
          </Specimen>
        </div>
      </Chapter>

      <Chapter id='lists' title='Lists, chips and filters'>
        <Specimens>
          <Specimen state='Group heading'>
            <div data-sample='group-heading'>
              <GroupHeading title='Yesterday' value='−€42.10' />
            </div>
          </Specimen>
          <Specimen state='Pinned group heading over a hovered row'>
            <div data-sample='pinned-heading' data-passes-under className='px-3'>
              <GroupHeading title='Yesterday' value='−€42.10' />
              <Row
                data-highlighted
                className='-mt-6'
                leading={<Mark icon={<ShoppingBasket />} />}
                title='Example Shop'
                detail='Groceries'
                value='−€11.71'
              />
            </div>
          </Specimen>
          <Specimen state='Group heading with an icon'>
            <div data-sample='group-heading-icon'>
              <GroupHeading title='Late' icon={<CircleAlert />} tone='attention' value='€77.00' />
            </div>
          </Specimen>
          <Specimen state='Group heading with a total and an action'>
            <div data-sample='group-heading-action'>
              <GroupHeading
                title='Tomorrow'
                value='€42.10'
                action={<Button variant='text'>All dates</Button>}
              />
            </div>
          </Specimen>
          <Specimen state='Scroll bar over a pinned group heading'>
            <div data-sample='scroll-pinned'>
              <ScrollArea label='Pinned heading' className='-mx-3 h-24' viewportClassName='px-3'>
                <GroupHeading title='Yesterday' value='−€42.10' />
                <p className='py-3 font-text'>{LONG_NAME.repeat(4)}</p>
              </ScrollArea>
            </div>
          </Specimen>
          <Specimen state='Scroll area beside the page: with nothing to scroll, the page scrolls'>
            <div data-sample='scroll-beside'>
              <ScrollArea
                isBesidePage
                data-side-scroller=''
                label='Beside the page'
                className='h-24'
              >
                <p className='py-3 font-text'>Nothing to scroll here</p>
              </ScrollArea>
            </div>
          </Specimen>
          <Specimen state='Group heading, long title'>
            <GroupHeading title={LONG_NAME} value='+€1,234,567.89' />
          </Specimen>
          <Specimen state='Group heading, total under the date'>
            <div data-sample='group-heading-wrapped' className='w-44'>
              <GroupHeading title='Mon 12 Oct' value='+€1,234,567.89' />
            </div>
          </Specimen>
          <Specimen state='Line without an action, amount under the label'>
            <div data-sample='row-line-wrapped' className='w-44'>
              <RowLine title='Left over' value='−€1,234,567,890.12' />
            </div>
          </Specimen>
          <Specimen state='Mark of a chosen category'>
            <Mark data-sample='mark-effect' size='effect' icon={<ShoppingBasket />} />
            <Mark data-sample='mark-target' size='target' icon={<ShoppingBasket />} />
          </Specimen>
          <Specimen state='Mark at the top of details'>
            <Mark data-sample='mark-identity' size='identity' icon={<ShoppingBasket />} />
          </Specimen>
          <Specimen state='Mark beside a category name in a table'>
            <Mark data-sample='mark-cell' size='cell' icon={<ShoppingBasket />} />
          </Specimen>
          <Specimen state='Mark on a day with a bill'>
            <Mark data-sample='mark-due' size='due' icon={<ShoppingBasket />} />
          </Specimen>
          <Specimen state='Row in a preview of a change'>
            <div data-sample='preview-row'>
              <PreviewRow
                leading={<Mark size='preview' icon={<ShoppingBasket />} />}
                title='Example Shop'
                detail='18 Jun 2026 · Groceries'
                value='−€11.71'
              />
            </div>
            <PreviewRow
              leading={<Mark size='preview' icon={<ShoppingBasket />} />}
              title={LONG_NAME}
              detail={UNBROKEN}
              value='−€1,234,567.89'
            />
            <div data-sample='preview-row-bones'>
              <PreviewRowBones count={2} />
            </div>
            <div data-sample='preview-row-bones-unmarked'>
              <PreviewRowBones count={2} marked={false} />
            </div>
          </Specimen>
          <Specimen state='Dated row'>
            <div className='@container/rows'>
              <Row
                data-sample='row-dated'
                className='[--lead-width:var(--spacing-date)]'
                lead='18 Jun'
                leading={<Mark icon={<ShoppingBasket />} />}
                title='Example Shop'
                detail='Groceries'
                value='−€11.71'
              />
            </div>
          </Specimen>
          <Specimen state='Dated row with a category cell and no account from 1000 px'>
            <div className='@container/rows'>
              <Row
                data-sample='row-dated-one'
                className='[--lead-width:var(--spacing-date)]'
                lead='18 Jun'
                leading={<Mark icon={<ShoppingBasket />} />}
                title='Example Shop'
                detail='Groceries'
                cells={[
                  <Fragment key='category'>
                    <Mark size='cell' icon={<ShoppingBasket />} />
                    <span>Groceries</span>
                  </Fragment>,
                  null,
                ]}
                value='−€11.71'
              />
            </div>
          </Specimen>
          <Specimen state='Second amount'>
            <div className='@container/rows'>
              <Row
                data-sample='row-second'
                leading={<Mark icon={<ShoppingBasket />} />}
                title='Example Shop'
                detail='Groceries'
                value='−£20.00'
                secondValue='−€23.40'
              />
            </div>
          </Specimen>
          <Specimen state='Second amount, dated, long text'>
            <div className='@container/rows'>
              <Row
                data-sample='row-second-long'
                className='[--lead-width:var(--spacing-date-year)]'
                lead='18 Jun 2025'
                leading={<Mark icon={<ShoppingBasket />} />}
                title={LONG_NAME}
                detail={UNBROKEN}
                value='−£1,234,567.89'
                secondValue='−€1,444,444.43'
              />
            </div>
          </Specimen>
          <Specimen state='A detail that stays whole: with room for the second value, without, and under the value'>
            <div className='flex flex-col'>
              {(
                [
                  ['row-whole-detail', 'w-80', '+€2.50'],
                  ['row-whole-detail-alone', 'w-80', 'Higher than usual'],
                  ['row-whole-detail-under', 'w-72', 'Higher than usual'],
                ] as const
              ).map(([sample, width, secondValue]) => (
                <div key={sample} className={cn('@container/rows max-w-full', width)}>
                  <Row
                    data-sample={sample}
                    leading={<Mark icon={<ShoppingBasket />} />}
                    title='Example Shop'
                    wholeDetail={[{text: 'Expected 13 Oct · 22 days late'}, {text: '22 days late'}]}
                    value='−€123.40'
                    secondValue={secondValue}
                  />
                </div>
              ))}
            </div>
          </Specimen>
          <Specimen state='Row with category and account cells from 1000 px'>
            <Row
              data-sample='row-cells'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · Example Bank'
              cells={[
                <Fragment key='category'>
                  <Mark size='cell' icon={<ShoppingBasket />} />
                  <span>Groceries</span>
                </Fragment>,
                <span key='account'>Example Bank</span>,
              ]}
              value='−£20.00'
              secondValue='−€23.40'
            />
          </Specimen>
          <Specimen state='Detail on as many lines as it needs'>
            <Row
              data-sample='row-wrapped'
              look='wrapped'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail={LONG_NAME}
            />
          </Specimen>
          <Specimen state='The same without a second amount'>
            <Row
              data-sample='row-cells-usual'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · Savings'
              cells={[
                <Fragment key='category'>
                  <Mark size='cell' icon={<ShoppingBasket />} />
                  <span>Groceries</span>
                </Fragment>,
                <span key='account'>Savings</span>,
              ]}
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Account on two lines from 1211 px'>
            <Row
              data-sample='row-cells-long'
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries'
              cells={[
                <Fragment key='category'>
                  <Mark size='cell' icon={<ShoppingBasket />} />
                  <span>Groceries</span>
                </Fragment>,
                <span key='account' data-sample='row-account-long'>
                  {LONG_NAME}
                </span>,
              ]}
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Line without an action'>
            <div data-sample='row-line'>
              <RowLine leading={<Mark icon={<Scale />} />} title='Left over' value='−€1,234.56' />
            </div>
          </Specimen>
          <Specimen state='Line without an action, with a detail'>
            <div data-sample='row-line-detail'>
              <RowLine
                leading={<Mark icon={<Scale />} />}
                title='Savings'
                detail='••4300'
                value='€1,234.56'
              />
            </div>
          </Specimen>
          <Specimen state='Line whose words wrap instead of being cut'>
            <div data-sample='row-line-wraps' className='w-44'>
              <RowLine
                look='wrapped'
                title={LONG_NAME}
                detail='Matched to a transaction that was deleted since'
                value='−€1,234.56'
              />
            </div>
          </Specimen>
          <Specimen state='Line whose title is never cut'>
            <div data-sample='row-line-whole' className='w-44'>
              <RowLine look='wrapped' wholeTitle title={LONG_NAME} value='−€1,234.56' />
            </div>
          </Specimen>
          <Specimen state='Line with the large bank mark'>
            <div data-sample='row-line-large'>
              <RowLine
                leading={<BankMark size='way' name='Example Bank' />}
                title='Savings'
                detail='••4300'
                value='€1,234.56'
              />
            </div>
          </Specimen>
          <Specimen state='Page columns: side column from 1000 px'>
            <div data-sample='page-columns'>
              <PageFrame>
                <PageColumns
                  main={
                    <>
                      <GroupHeading title='Main column' value='−€42.10' />
                      <GroupHeading title='Longer than the side' value='−€8.40' />
                    </>
                  }
                  side={<GroupHeading title='Side column' value='+€12.00' />}
                  sideLabel='Side column'
                />
              </PageFrame>
            </div>
          </Specimen>
          <Specimen state='Page columns that keep a height, and a side column of its own'>
            <div data-sample='page-columns-kept'>
              <PageColumns
                minHeight={180}
                main={<GroupHeading title='Main column' value='−€42.10' />}
              />
            </div>
            <div data-sample='side-column' className='wide:grid wide:grid-cols-2'>
              <GroupHeading title='Main column' value='−€42.10' />
              <SideColumn label='Side column of its own'>
                <GroupHeading title='Side column' value='+€12.00' />
              </SideColumn>
            </div>
          </Specimen>
          <Specimen state="Side panel's place, with its list and taken by a panel">
            <div className='flex flex-col gap-3'>
              <div data-sample='side-place'>
                <SidePlace
                  list={<GroupHeading title='List' value='+€12.00' />}
                  panel={{ref: null, isOpen: false}}
                />
              </div>
              <div data-sample='side-place-taken' className='h-20'>
                <SidePlace
                  list={<GroupHeading title='List' value='+€12.00' />}
                  panel={{ref: null, isOpen: true}}
                />
              </div>
            </div>
          </Specimen>
          <Specimen state="A panel's header without its panel">
            <div data-sample='layer-header'>
              <LayerHeader
                presentation='panel'
                title='Merchant'
                onBack={() => undefined}
                onClose={() => undefined}
              />
            </div>
          </Specimen>
          <Specimen state='Page columns whose side column scrolls with the page'>
            <div data-sample='page-columns-scroll'>
              <PageColumns
                sideScrolls
                main={<GroupHeading title='Main column' value='−€42.10' />}
                side={<GroupHeading title='Side column' value='+€12.00' />}
              />
            </div>
            <div data-sample='side-column-scroll' className='wide:grid wide:grid-cols-2'>
              <GroupHeading title='Main column' value='−€42.10' />
              <SideColumn scrolls>
                <GroupHeading title='Side column' value='+€12.00' />
              </SideColumn>
            </div>
          </Specimen>
          <Specimen state='Page title row, at rest and with the page scrolled under it'>
            <div className='flex flex-col gap-3'>
              <div data-sample='page-title-row'>
                <TitleRow>
                  <GroupHeading title='Title' />
                </TitleRow>
              </div>
              <div data-sample='under-title-row'>
                <UnderTitleRow title={<GroupHeading title='Title' />}>
                  <GroupHeading title='Under the title' />
                </UnderTitleRow>
              </div>
              <div data-sample='page-title-row-stuck' className='*:first:fixed *:first:-top-4'>
                <TitleRow>
                  <GroupHeading title='Title' />
                </TitleRow>
              </div>
            </div>
          </Specimen>
          <Specimen state='A title and its controls: beside it, and below it without room'>
            <div className='flex flex-col gap-3'>
              {(['w-72', 'w-52'] as const).map((width) => (
                <div key={width} data-sample={`title-line-${width}`} className={cn('flex', width)}>
                  <TitleLine
                    lead={<IconButton variant='soft' label='Back' icon={<ArrowLeft />} />}
                    tools={
                      <Button variant='header' onClick={() => undefined}>
                        All recurring
                      </Button>
                    }
                  >
                    <PageTitle as='h2'>Trends</PageTitle>
                  </TitleLine>
                </div>
              ))}
            </div>
          </Specimen>
          <Specimen state='A scrolled list fades out under what is pinned, up to 1000 px'>
            <div className='flex flex-col gap-6'>
              <ScrolledList sample='scroll-edge' scrolledBy={120} />
              <ScrolledList sample='scroll-edge-pushed' scrolledBy={278} />
            </div>
          </Specimen>
          <Specimen state='What scrolls fades at each edge where more follows'>
            <FadedLists />
          </Specimen>
          <Specimen state="Page columns: the phone's row, up to 1000 px">
            <div data-sample='page-phone-row'>
              <PhoneFrameProvider>
                <AppPhoneHeader />
                <PageFrame
                  phoneRow={
                    <div data-phone-row className='flex-1'>
                      <GroupHeading title='Balance and Add data' value='+€1,234.56' />
                    </div>
                  }
                >
                  <GroupHeading title='Main column' value='−€42.10' />
                </PageFrame>
              </PhoneFrameProvider>
            </div>
          </Specimen>
          <Specimen state='Mark of a bank: initials, a logo, in a row, no name'>
            <div className='flex items-start gap-3'>
              <span data-sample='bank-mark-initials'>
                <BankMark name='Wide Mwsample' />
              </span>
              <span data-sample='bank-mark-logo'>
                <BankMark name='Example Bank' artwork={{logo: SAMPLE_BANK_LOGO}} />
              </span>
              <span data-sample='bank-mark-row'>
                <BankMark size='row' name='Example Bank' artwork={{logo: SAMPLE_BANK_LOGO}} />
              </span>
              <span data-sample='bank-mark-unnamed'>
                <BankMark name={null} />
              </span>
            </div>
          </Specimen>
          <Specimen state='Picked'>
            <Row
              data-sample='row-picked'
              aria-pressed
              data-picked
              leading={<Mark icon={<ShoppingBasket />} />}
              title='Example Shop'
              detail='Groceries · 18 Jun'
              value='−€11.71'
            />
          </Specimen>
          <Specimen state='Dated row, long text'>
            <div className='@container/rows'>
              <Row
                data-sample='row-dated-long'
                className='[--lead-width:var(--spacing-date-year)]'
                lead='18 Jun 2025'
                leading={<Mark icon={<ShoppingBasket />} />}
                title={LONG_NAME}
                detail={UNBROKEN}
                value='−€1,234,567.89'
              />
            </div>
          </Specimen>
          <Specimen state='Filter chips: editable, remove only, focus on each part'>
            <div className='flex flex-wrap gap-x-1.5 gap-y-1'>
              <FilterChip
                data-sample='chip'
                label='Groceries'
                name='category'
                openerName='chosen-category'
                onEdit={() => undefined}
                onRemove={() => undefined}
              />
              <FilterChip label='Uncategorized' name='filter' onRemove={() => undefined} />
              <FilterChip
                isWaiting
                data-sample='chip-waiting'
                label='Recurring'
                name='filter'
                onRemove={() => undefined}
              />
              <FilterChip
                isWhole
                data-sample='chip-whole'
                label='Over €250'
                name='amount'
                onEdit={() => undefined}
                onRemove={() => undefined}
              />
              <ForcedWithin data-sample='chip-focus' force='focus' parts='button'>
                <FilterChip
                  label='Over €100'
                  name='amount'
                  onEdit={() => undefined}
                  onRemove={() => undefined}
                />
              </ForcedWithin>
            </div>
          </Specimen>
          <Specimen state='Filter chips on a phone, on one line that scrolls'>
            <ChipLineDemo />
          </Specimen>
          <Specimen state='Filter chip, long text'>
            <FilterChip
              label={UNBROKEN}
              name='merchant'
              onEdit={() => undefined}
              onRemove={() => undefined}
            />
          </Specimen>
          <Specimen state='Search line: field button, with and without filters'>
            <div className='flex items-center gap-2.25'>
              <div className='min-w-0 flex-1'>
                <Typed>{(typed) => <SearchField label='Search transactions' {...typed} />}</Typed>
              </div>
              <Button data-sample='field-button' variant='field' icon={<SlidersHorizontal />}>
                <span className='max-wide:sr-only'>Filters</span>
              </Button>
              <Button data-sample='field-button-locked' variant='field' locked>
                Save
              </Button>
              <Button
                data-sample='field-button-active'
                variant='field'
                data-active=''
                icon={<SlidersHorizontal />}
              >
                <span className='max-wide:sr-only'>Filters · 2</span>
              </Button>
              <Button
                data-sample='field-button-focus'
                data-force='focus'
                variant='field'
                icon={<SlidersHorizontal />}
              >
                <span className='max-wide:sr-only'>Filters</span>
              </Button>
            </div>
          </Specimen>
          <Specimen state='List end: loading more, the edge of a list that is loaded whole, failed'>
            <div className='flex flex-col gap-4'>
              <ListEnd
                pages={{...NEXT_PAGES, isFetchingNextPage: true}}
                loaded={50}
                noun='transactions'
                failure={null}
              />
              <div data-sample='list-end-loaded' className='pt-4'>
                <LoadedListEnd shown={50} total={120} onMore={() => undefined} />
              </div>
              <div data-sample='list-end-cells'>
                <ListEnd
                  bones={<RowBones count={2} cells />}
                  pages={{...NEXT_PAGES, isFetchingNextPage: true}}
                  loaded={50}
                  noun='transactions'
                  failure={null}
                />
              </div>
              <div data-sample='list-end-failed'>
                <ListEnd
                  pages={{...NEXT_PAGES, isFetchNextPageError: true}}
                  loaded={50}
                  noun='transactions'
                  failure="Couldn't load more transactions."
                />
              </div>
            </div>
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='selection' title='Selection bar'>
        <div className='grid gap-6'>
          <Specimen state='Rows picked, with a hovered, a focused and an unavailable action'>
            <div data-sample='bar'>
              <SelectionBar {...BAR} selected={3}>
                <BarAction icon={<Shapes />} data-sample='bar-action' data-force='hover'>
                  Category
                </BarAction>
                <BarAction icon={<Tag />} data-sample='bar-focus' data-force='focus'>
                  Tag
                </BarAction>
                <BarAction icon={<CircleSlash2 />} data-sample='bar-unavailable' unavailable>
                  Leave out
                </BarAction>
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='All picked'>
            <div data-sample='bar-all'>
              <SelectionBar {...BAR} selected={1284} isAll>
                {BAR_ACTION}
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='At the foot of the page, until Cancel or Escape'>
            <FloatingBarDemo />
          </Specimen>
          <Specimen state='Nothing picked yet'>
            <div data-sample='bar-none'>
              <SelectionBar {...BAR} selected={0}>
                <BarAction icon={<Shapes />} data-sample='bar-disabled' disabled>
                  Category
                </BarAction>
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='Rows picked while offline'>
            <div data-sample='bar-reason'>
              <SelectionBar
                {...BAR}
                selected={3}
                reason={'Offline\u00a0· Connect to save'}
                widestLine={'Offline\u00a0· Connect to check'}
              >
                {BAR_ACTION}
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='Saving, when Cancel is off'>
            <div data-sample='bar-saving'>
              <SelectionBar {...BAR} selected={1234567} isCancelDisabled sent='1,234,567 selected'>
                <BarAction disabled icon={<Shapes />}>
                  Category
                </BarAction>
                <BarAction busy icon={<Tag />} now='Saving…'>
                  Tag
                </BarAction>
                <BarAction disabled icon={<CircleSlash2 />}>
                  Leave out
                </BarAction>
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='Unconfirmed'>
            <div data-sample='bar-unconfirmed'>
              <SelectionBar {...BAR} selected={3} sent='3 not confirmed'>
                <BarAction disabled icon={<Shapes />}>
                  Category
                </BarAction>
                <BarAction icon={<Tag />} now='Check again'>
                  Tag
                </BarAction>
                <BarAction disabled icon={<CircleSlash2 />}>
                  Leave out
                </BarAction>
              </SelectionBar>
            </div>
          </Specimen>
          <Specimen state='Unconfirmed while offline'>
            <div data-sample='bar-offline'>
              <SelectionBar {...BAR} selected={3} sent={'Offline\u00a0· Connect to check'}>
                <BarAction disabled icon={<Shapes />}>
                  Category
                </BarAction>
                <BarAction icon={<Tag />} now='Check again' widest='Checking…' unavailable>
                  Tag
                </BarAction>
                <BarAction disabled icon={<CircleSlash2 />}>
                  Leave out
                </BarAction>
              </SelectionBar>
            </div>
          </Specimen>
        </div>
      </Chapter>

      <Chapter id='loading' title='Loading'>
        <div data-sample='bones' className='wide:w-1/2'>
          <RowBones count={3} />
        </div>
        <Specimen state='Two columns where there is room'>
          <div data-sample='bones-columns'>
            <RowBones count={4} columns={2} />
          </div>
        </Specimen>
        <Specimen state='Of rows with cells from 1000 px'>
          <div data-sample='bones-cells'>
            <RowBones count={2} cells />
          </div>
        </Specimen>
        <Specimen state='Of rows without a mark'>
          <div data-sample='bones-unmarked'>
            <RowBones count={2} marked={false} />
          </div>
        </Specimen>
        <Specimen state='Loading rows with a bar, whose texts wrap'>
          <div data-sample='bones-barred'>
            <RowBones
              count={2}
              look='wrapped'
              barred
              rows={[{title: 'Example account', value: '50.0%'}]}
            />
          </div>
        </Specimen>
        <Specimen state='Of rows with a date and cells from 1000 px'>
          <div data-sample='bones-dated'>
            <RowBones count={2} rows={[DATED_BONES]} />
          </div>
        </Specimen>
        <Specimen state='The same without an account'>
          <div data-sample='bones-dated-one'>
            <RowBones count={2} rows={[{...DATED_BONES, cells: ['Groceries', undefined]}]} />
          </div>
        </Specimen>
        <Specimen state='Of rows with one line'>
          <div data-sample='bones-line' className='wide:w-1/2'>
            <RowBones count={2} rows={[{title: 'Groceries', value: '€100.00'}]} />
          </div>
        </Specimen>
        <Specimen state='Of rows narrower than their words'>
          <div data-sample='bones-narrow' className='w-40'>
            <RowBones count={2} />
          </div>
        </Specimen>
        <Specimen state='Of rows whose words wrap'>
          <div data-sample='bones-wrapped' className='w-60'>
            <RowBones
              count={1}
              columns={1}
              look='wrapped'
              rows={[{title: 'Example words that need a second line', detail: 'Example words'}]}
            />
          </div>
        </Specimen>
        <Specimen state='Of rows that lead on'>
          <div data-sample='bones-leads-on'>
            <RowBones
              count={2}
              look='wrapped'
              leadsOn
              marked={false}
              rows={[{title: 'Groceries', value: '10 transactions'}]}
            />
          </div>
        </Specimen>
        <Specimen state='Over words that are not known to come'>
          <p data-sample='bones-over' className='font-text text-row'>
            <BoneOver>Example words</BoneOver>
          </p>
        </Specimen>
        <Specimen state='A large total, and a chart'>
          <div data-sample='bones-total'>
            <TotalBone />
          </div>
          <div data-sample='bones-chart' className='wide:w-1/2'>
            <ChartRoom loadingIn='EUR' />
          </div>
        </Specimen>
        <Specimen state='Rows of another shape, in the same grid'>
          <div data-sample='bones-grid' className='wide:w-1/2'>
            <BoneGrid count={2} columns={1} still>
              {() => <WordBone words='Example words' />}
            </BoneGrid>
          </div>
        </Specimen>
        <Specimen state='As wide as words, on as many lines'>
          <p data-sample='bones-lines' className='w-40 font-text text-row'>
            <WordBone words='Example words that need two lines' />
          </p>
        </Specimen>
        <Specimen state='A shape, and a word in a line of text'>
          <div data-sample='bones-shape'>
            <LineBone className='h-mark w-24' />
          </div>
          <p data-sample='bones-word' className='text-row'>
            <WordBone className='w-24' />
          </p>
          <p data-sample='bones-words' className='font-text text-row'>
            <WordsBone>Example Savings</WordsBone>
          </p>
        </Specimen>
        <Specimen state='A mark'>
          <div data-sample='bones-mark'>
            <MarkBone size='identity' />
          </div>
          <div data-sample='bones-mark-cell'>
            <MarkBone size='cell' />
          </div>
        </Specimen>
        <Specimen state='Of rows with the large bank mark'>
          <div data-sample='bones-large' className='wide:w-1/2'>
            <RowBones count={1} largeMark />
          </div>
        </Specimen>
        <Specimen state='Still, before anything is asked for'>
          <div data-sample='bones-still' className='wide:w-1/2'>
            <RowBones count={2} still />
          </div>
        </Specimen>
      </Chapter>

      <Outlines />

      <ReportParts />

      <CalendarParts />
      <DayGrids />
      <PictureChoices />
      <ColorChoices />
      <PinnedParts />

      <RecurringParts />

      <SharedRows />
      <SignParts />

      <StepParts />

      <FormParts />

      <Interactive />
      <UnknownSections />
    </div>
  );
}
