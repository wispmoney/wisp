import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';
import {ArrowLeft, Ellipsis, Repeat, SlidersHorizontal, Wallet} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FIELD_LOOK} from '@/components/core/field';
import {Figure} from '@/components/core/figure';
import {FormMessage} from '@/components/core/form-message';
import {IconButton} from '@/components/core/icon-button';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {LineFitCopy} from '@/components/core/line-fit-copy';
import {PageColumns, PageFrame} from '@/components/core/page-columns';
import {PAGE_TITLE, TITLE_BESIDE_SIGN} from '@/components/core/page-look';
import {PageSwitch} from '@/components/core/page-switch';
import {WeekDays} from '@/components/core/payment-calendar';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import {type StepRibbon, stepColumns} from '@/components/core/step-look';
import {RibbonPlace, STEP_TITLE, StepSheet} from '@/components/core/step-page';
import {Tabs} from '@/components/core/tabs';
import {QUIET_LOOK, TEXT_ROOM} from '@/components/core/text-look';
import {TitleLine} from '@/components/core/title-line';
import {TotalBone} from '@/components/core/total';
import {WordmarkPicture} from '@/components/core/wordmark';
import {GroupBones} from '@/components/shared/group-bones';
import {BalanceChangeRoom} from '@/features/accounts/components/balance-change';
import {BankBones} from '@/features/accounts/components/bank-bones';
import {TotalLabel} from '@/features/accounts/components/total-label';
import {RANGE_TABS} from '@/features/accounts/utils/balance-range';
import {SETUP_TITLE, SKIP_SETUP} from '@/features/add-data/utils/first-setup-copy';
import {balancesLineRoom, reportLineRoom} from '@/features/banking/utils/line-room';
import {SectionRowBones} from '@/features/home/components/home-bones';
import {HOME_SECTIONS} from '@/features/home/utils/section-names';
import {SETTINGS_GROUPS} from '@/features/settings/sections';
import {
  BESIDE_SECTION,
  SECTIONS,
  SECTIONS_NAME,
  SECTION_COLUMN,
  SETTINGS_COLUMNS,
  UNDER_TITLE,
} from '@/features/settings/settings-look';
import {
  DOCUMENTS,
  DOCUMENT_ALONE,
  DOCUMENT_COLUMNS,
  DOCUMENT_HEADER,
  DOCUMENT_HEADER_ALONE,
  DOCUMENT_LINKS,
  DOCUMENT_PAGE,
  DOCUMENT_TITLE,
} from '@/features/support/document-look';
import {COUNTS_FAILED, ListMeta} from '@/features/transactions/components/list-meta';
import {ReadingLabel} from '@/features/trends/components/report-frame';
import {TRENDS_TABS} from '@/features/trends/trends-tabs';
import {
  KIND_PLACE,
  NOTE_PLACE,
  SUMMARY_ROW,
  TOTAL_PLACE,
  TOTAL_ROOM,
  UPCOMING_TITLE,
} from '@/features/upcoming/schedule-look';
import {cn} from '@/utils/cn';

import {CALENDAR} from './opening-calendar';
import type {InApp, Outside} from './opening-kind';
import {
  AddButton,
  Balance,
  ChartBones,
  Circle,
  DayLineBones,
  Delta,
  FieldBones,
  type OpeningPage,
  ReportDeltaBones,
  ReportTotal,
  Section,
  SpendingDeltaRoom,
  StatBones,
  StepperBones,
  TabletRow,
  TitleBone,
  TitleInPage,
  Total,
} from './opening-parts';

const nothing = () => undefined;

const homeRow = (
  <>
    <Balance />
    <AddButton className='ml-auto' />
    <Circle />
  </>
);

const ACCOUNT_WORDS = [{title: 'Example account', value: '€1,000.00'}];

const home: OpeningPage = {
  phoneHeader: homeRow,
  content: (
    <PageFrame className='mb-6'>
      <TabletRow>{homeRow}</TabletRow>
      <PageColumns
        main={
          <div className='flex flex-col gap-8'>
            <div className='@container'>
              <div className='flex min-h-context items-center'>
                <TitleLine
                  tools={
                    <div className='-mr-1.5'>
                      <StepperBones />
                    </div>
                  }
                >
                  <span className='text-context'>
                    <WordBone words='Spending' />
                  </span>
                </TitleLine>
              </div>
              <div data-room='notesRoom' />
              <Total />
              <div data-room='deltaRoom'>
                <Delta room={<SpendingDeltaRoom />} />
              </div>
              <ChartBones />
              <DayLineBones title='Day by day' />
              <StatBones />
            </div>
            <div data-sized data-part='section' className='wide:hidden'>
              <Section words='By category' rows={3} hasBar />
            </div>
            <div data-sized data-needs className='max-wide:hidden'>
              <SectionHeading title={<WordBone words={HOME_SECTIONS.needs} />} />
              <div data-room='needsRoom' className='overflow-hidden'>
                <SectionRowBones part='needs' count={1} />
              </div>
            </div>
            <div data-sized data-part='section' className='max-wide:hidden'>
              <Section words='Latest transactions' rows={4} />
            </div>
          </div>
        }
        side={
          <div className='flex flex-col gap-8'>
            <div className='font-text'>
              <div className='flex items-start gap-3'>
                <div className='@container min-w-0 flex-1'>
                  <div className='flex min-h-control items-center text-context'>
                    <WordBone words='Total balance' />
                  </div>
                  <div data-room='balanceRoom' className='flex'>
                    <Figure size='side-total' longest={{text: '€10,000.00', cents: 2}}>
                      <WordBone className='w-[4.5em]' />
                    </Figure>
                  </div>
                </div>
                <AddButton />
              </div>
              <div className='mt-1 flex text-detail'>
                <WordBone className='w-24' />
              </div>
              <div
                data-room='accountsRoom'
                className='mt-4 overflow-hidden border-t border-rule [&_[data-bone-row]]:border-b [&_[data-bone-row]]:border-rule'
              >
                <RowBones count={1} rows={ACCOUNT_WORDS} />
                <div data-sized>
                  <RowBones count={1} rows={ACCOUNT_WORDS} />
                </div>
              </div>
            </div>
            <div data-sized>
              <Section words='By category' rows={5} hasBar />
            </div>
          </div>
        }
      />
    </PageFrame>
  ),
};

const transactions: OpeningPage = {
  content: (
    <PageFrame className='mb-6'>
      <PageColumns
        main={
          <>
            <div className='flex'>
              <TitleLine tools={<IconButton label='More' icon={<Ellipsis />} />}>
                <TitleBone words='Transactions' />
              </TitleLine>
            </div>
            <div className='flex items-center gap-2.25 pt-2 pb-1'>
              <span data-part='field' className={cn(FIELD_LOOK, 'min-h-field min-w-0 flex-1')} />
              <Button data-part='filters' variant='field' icon={<SlidersHorizontal />}>
                <span className='max-wide:sr-only'>Filters</span>
              </Button>
            </div>
            <ListMeta failed={COUNTS_FAILED}>
              <WordBone className='w-32' />
            </ListMeta>
            <GroupBones counts={[2, 1, 3, 2]} cells />
          </>
        }
        side={<div className='h-side-height' />}
      />
    </PageFrame>
  ),
};

const tabsOf = (labels: string[]) => labels.map((label) => ({value: label, label}));

const trends: OpeningPage = {
  content: (
    <PageFrame className='mb-6 wide:mb-page-top'>
      <PageColumns
        main={
          <>
            <div className='pb-2'>
              <div className='flex max-md:pb-px wide:pb-2'>
                <TitleLine
                  tools={
                    <div className='-mr-1.5 flex grow items-center justify-between'>
                      <StepperBones />
                      <IconButton label='Accounts' icon={<Wallet />} />
                    </div>
                  }
                >
                  <TitleBone words='Trends' />
                </TitleLine>
              </div>
              <PageSwitch
                label='Show'
                value='spending'
                onValueChange={nothing}
                items={TRENDS_TABS}
              />
            </div>
            <div className='@container'>
              <ReadingLabel>
                <WordBone className='w-24' />
              </ReadingLabel>
              <ReportTotal />
              <div data-room='deltaRoom'>
                <ReportDeltaBones />
              </div>
              <ChartBones />
              <DayLineBones title='Day by day' {...reportLineRoom(CALENDAR)} />
            </div>
          </>
        }
        side={<div className='h-side-height' />}
      />
    </PageFrame>
  ),
};

const upcomingTitle = (
  <TitleLine
    tools={
      <Button variant='header' disabled icon={<Repeat className='max-sm:hidden' />}>
        All recurring
      </Button>
    }
  >
    <TitleBone words='Upcoming' look={UPCOMING_TITLE} />
  </TitleLine>
);

const PAYMENTS = [1, 2, 1];

const upcoming: OpeningPage = {
  phoneHeader: upcomingTitle,
  content: (
    <div className='wide:overflow-x-clip'>
      <PageFrame className='mb-6 wide:w-screen'>
        <PageColumns
          main={
            <>
              <TitleInPage>{upcomingTitle}</TitleInPage>
              <div className={SUMMARY_ROW}>
                <div className={KIND_PLACE}>
                  <PageSwitch
                    label='Kind'
                    value='Bills'
                    onValueChange={nothing}
                    items={tabsOf(['Bills', 'Income'])}
                  />
                </div>
                <div className={TOTAL_PLACE}>
                  <div className={TOTAL_ROOM}>
                    <TotalBone />
                  </div>
                </div>
              </div>
              <div className={NOTE_PLACE}>
                <WordBone className='w-44 text-meta' />
              </div>
              <div className='pt-3'>
                <WeekDays />
                <div
                  data-part='calendar'
                  data-days={RECURRING_UPCOMING_DAYS}
                  className='grid grid-cols-7 gap-day-gap'
                >
                  <span className='rounded-row bg-surface' />
                </div>
              </div>
              <div className='pt-4 wide:hidden'>
                <GroupBones counts={PAYMENTS} />
              </div>
            </>
          }
          side={<GroupBones counts={PAYMENTS} />}
        />
      </PageFrame>
    </div>
  ),
};

const accountsTitle = (
  <>
    <span className='wide:hidden'>
      <IconButton variant='soft' label='Back' icon={<ArrowLeft />} />
    </span>
    <div className='min-w-0 max-wide:@container max-wide:flex-1'>
      <TitleBone words='Accounts' look={`${PAGE_TITLE} ${TITLE_BESIDE_SIGN}`} />
    </div>
    <div className='-mr-1.5 ml-auto flex shrink-0 items-center gap-3'>
      <AddButton />
    </div>
  </>
);

const accounts: OpeningPage = {
  phoneHeader: accountsTitle,
  content: (
    <PageFrame className='mb-6'>
      <PageColumns
        main={
          <>
            <TitleInPage>{accountsTitle}</TitleInPage>
            <div className='@container'>
              <TotalLabel>
                <WordBone words='Total balance' />
              </TotalLabel>
              <Total />
              <Delta room={<BalanceChangeRoom currency='EUR' />} />
              <ChartBones />
              <DayLineBones title='Month by month' {...balancesLineRoom(CALENDAR)} />
              <Tabs label='Range' value='1y' onValueChange={nothing} items={RANGE_TABS} />
            </div>
            <BankBones />
          </>
        }
        side={
          <div data-mix>
            <SectionHeading title={<WordBone words='Where your money is' />} />
            <div data-share-bar className='pt-1 pb-2'>
              <LineBone className='h-share-bar' />
            </div>
            <RowBones
              count={2}
              look='wrapped'
              dotted
              rows={[{title: 'Example account', value: '50.0%'}]}
            />
          </div>
        }
      />
    </PageFrame>
  ),
};

const placeRow = (title: string, mark: string, detail?: string) => (
  <Row
    key={title}
    look='place'
    icon={false}
    leading={<LineBone className={mark} />}
    title={<WordBone words={title} />}
    detail={detail && <WordBone words={detail} />}
  />
);

const EMAIL = 'user@example.com';

const settingsList = (
  <>
    <div data-part='first-row' className='wide:hidden'>
      {placeRow(EMAIL, 'size-avatar')}
    </div>
    <div data-part='first-row' className='max-wide:hidden'>
      {placeRow(EMAIL, 'size-avatar', 'Profile')}
    </div>
    {SETTINGS_GROUPS.map(({label, sections}) => (
      <div key={label} className={SECTIONS}>
        <div className={SECTIONS_NAME}>
          <WordBone words={label} />
        </div>
        {sections.map((section) => placeRow(section.label, 'size-4.5'))}
      </div>
    ))}
  </>
);

const back = (
  <Button data-part='back' variant='text' tone='ink' icon={<ArrowLeft />}>
    <WordBone words='Home' />
  </Button>
);

const settingsPage = (isSection: boolean): OpeningPage => ({
  phoneHeader: back,
  content: (
    <PageFrame className='mb-10'>
      <TabletRow>{back}</TabletRow>
      <div className='max-wide:hidden'>{back}</div>
      <div className={cn(SETTINGS_COLUMNS, 'max-wide:mt-0 max-wide:block')}>
        <div className={cn(BESIDE_SECTION, isSection && 'max-wide:hidden')}>
          <TitleBone words='Settings' />
          <div className={UNDER_TITLE}>{settingsList}</div>
        </div>
        <div
          className={cn(
            SECTION_COLUMN,
            'max-wide:border-0 max-wide:pl-0',
            !isSection && 'max-wide:hidden',
          )}
        >
          <TitleBone words='Section' />
        </div>
      </div>
    </PageFrame>
  ),
});

function stepPage({
  top,
  title,
  ribbon = 'room',
  isRibbonTall,
  children,
}: {
  top: ReactNode;
  title: string;
  ribbon?: StepRibbon;
  isRibbonTall?: boolean;
  children?: ReactNode;
}) {
  return (
    <StepSheet top={top}>
      <div className={stepColumns(ribbon)}>
        <div className='step-lead'>
          <RibbonPlace ribbon={ribbon} isTall={isRibbonTall} />
          <div data-part='title' className={STEP_TITLE}>
            {title.split(' ').length < 4 && <LineFitCopy words={title} />}
            <span className='tracking-(--text-step-title--letter-spacing)'>
              <WordBone words={title} />
            </span>
          </div>
        </div>
        <div className='step-body'>{children}</div>
      </div>
    </StepSheet>
  );
}

const accessTop = (
  <>
    <WordmarkPicture />
    <WordBone words='Help' />
  </>
);

const accessPage = (title: string, passwordAction?: string) =>
  stepPage({
    top: accessTop,
    title,
    ribbon: 'edge',
    children: (
      <>
        <div className='flex flex-col gap-5.25'>
          <FieldBones words='Email' />
          <FieldBones words='Password' action={passwordAction} />
        </div>
        <FormMessage message={null} />
        <div className='min-h-input rounded-action bg-surface' />
      </>
    ),
  });

const documentPage = (
  <div className={cn(DOCUMENT_PAGE, DOCUMENT_ALONE)}>
    <PageFrame className='mb-6'>
      <div className={cn(DOCUMENT_HEADER, DOCUMENT_HEADER_ALONE)}>
        <WordmarkPicture />
        <div className={DOCUMENT_LINKS}>
          {DOCUMENTS.map(({to, label}) => (
            <span
              key={to}
              className={cn('inline-flex items-center font-text', TEXT_ROOM, QUIET_LOOK)}
            >
              <WordBone words={label} />
            </span>
          ))}
        </div>
      </div>
      <div className={DOCUMENT_COLUMNS}>
        <div className='max-wide:hidden' />
        <div data-part='title' className={DOCUMENT_TITLE}>
          <WordBone words='Help' />
        </div>
      </div>
    </PageFrame>
  </div>
);

export const OPENING_PAGES: Record<InApp, OpeningPage> = {
  home,
  transactions,
  trends,
  upcoming,
  accounts,
  settings: settingsPage(false),
  section: settingsPage(true),
  app: {content: null},
};

export const PAGES_OUTSIDE: Record<Outside, ReactNode> = {
  login: accessPage('Log in to Wisp', 'Forgot your password?'),
  signup: accessPage('Create your account'),
  reset: stepPage({top: accessTop, title: 'Reset your password'}),
  link: stepPage({top: accessTop, title: 'Check your email'}),
  addData: stepPage({top: <WordBone words='Home' />, title: 'Add data', ribbon: 'sweep'}),
  setup: stepPage({
    top: (
      <>
        <WordmarkPicture />
        <WordBone words={SKIP_SETUP} />
      </>
    ),
    title: SETUP_TITLE,
    ribbon: 'sweep',
    isRibbonTall: true,
  }),
  step: stepPage({top: <WordBone words='Accounts' />, title: 'Add your data'}),
  document: documentPage,
};
