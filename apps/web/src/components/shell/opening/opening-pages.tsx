import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';
import {ArrowLeft, Ellipsis, Repeat, SlidersHorizontal, Wallet} from 'lucide-react';

import {Button} from '@/components/core/button';
import {FIELD_LOOK} from '@/components/core/field';
import {Figure, FigureRoom} from '@/components/core/figure';
import {FormMessage} from '@/components/core/form-message';
import {IconButton} from '@/components/core/icon-button';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {PageColumns, PageFrame} from '@/components/core/page-columns';
import {PageSwitch} from '@/components/core/page-switch';
import {Ribbon} from '@/components/core/ribbon';
import {RowBones} from '@/components/core/row-bones';
import {STEP_TITLE, StepSheet} from '@/components/core/step-page';
import {Tabs} from '@/components/core/tabs';
import {TitleLine} from '@/components/core/title-line';
import {TotalBone} from '@/components/core/total';
import {WordmarkPicture} from '@/components/core/wordmark';
import {GroupBones} from '@/components/shared/group-bones';
import {SETTINGS_GROUPS} from '@/features/settings/sections';
import {cn} from '@/utils/cn';

import type {OpeningKind} from './opening-kind';
import {
  AddButton,
  Balance,
  ChartBones,
  Circle,
  DayLine,
  Delta,
  FieldBones,
  type OpeningPage,
  PlaceRow,
  Section,
  Stat,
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
                <Delta />
              </div>
              <ChartBones />
              <DayLine />
              <FigureRoom
                as='pair'
                longest={{text: '€10,000.00'}}
                className='mt-1.5 border-b border-rule pt-1.75 pb-4.5'
              >
                <Stat />
                <Stat />
              </FigureRoom>
            </div>
            <div className='wide:hidden'>
              <Section words='By category' rows={3} hasBar />
            </div>
            <div className='max-wide:hidden'>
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
                <RowBones count={2} rows={[{title: 'Example account', value: '€1,000.00'}]} />
              </div>
            </div>
            <Section words='By category' rows={5} hasBar />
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
              <span className={cn(FIELD_LOOK, 'min-h-field min-w-0 flex-1')} />
              <Button data-part='filters' variant='field' icon={<SlidersHorizontal />}>
                <span className='max-wide:sr-only'>Filters</span>
              </Button>
            </div>
            <div className='flex min-h-meta items-center text-meta'>
              <WordBone className='w-32' />
            </div>
            <GroupBones counts={[2, 1, 3, 2]} cells />
          </>
        }
        side={<div className='h-side-height' />}
      />
    </PageFrame>
  ),
};

const TRENDS_TABS = ['Spending', 'Income', 'Left over', 'Balance'];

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
                value='Spending'
                onValueChange={nothing}
                items={tabsOf(TRENDS_TABS)}
              />
            </div>
            <div className='@container'>
              <div className='flex min-h-link items-center font-text text-delta'>
                <WordBone className='w-24' />
              </div>
              <Total />
              <Delta />
              <ChartBones />
              <DayLine />
            </div>
          </>
        }
      />
    </PageFrame>
  ),
};

const MOST_DAYS_DRAWN = 42;

const upcomingTitle = (
  <TitleLine
    tools={
      <Button variant='header' disabled icon={<Repeat className='max-sm:hidden' />}>
        All recurring
      </Button>
    }
  >
    <TitleBone words='Upcoming' />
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
              <div className='flex flex-col gap-x-6 wide:flex-row-reverse wide:items-center wide:justify-between'>
                <div className='wide:w-66 wide:max-w-[47%] wide:shrink-0'>
                  <PageSwitch
                    label='Kind'
                    value='Bills'
                    onValueChange={nothing}
                    items={tabsOf(['Bills', 'Income'])}
                  />
                </div>
                <div className='min-w-0 flex-1 max-wide:pt-6 max-wide:text-center wide:pt-4'>
                  <div className='@container min-h-total content-center'>
                    <TotalBone />
                  </div>
                </div>
              </div>
              <div className='flex min-h-note-line items-center max-wide:justify-center'>
                <WordBone className='w-44 text-meta' />
              </div>
              <div className='pt-3'>
                <div className='grid grid-cols-7 gap-day-gap py-1.5 text-center font-text text-tick text-ink-quiet wide:pb-3'>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                    <span key={day} className='truncate'>
                      {day}
                    </span>
                  ))}
                </div>
                <div
                  data-days={RECURRING_UPCOMING_DAYS}
                  className='grid auto-rows-(--spacing-day-full) grid-cols-7 gap-day-gap'
                >
                  {Array.from({length: MOST_DAYS_DRAWN}, (_, day) => (
                    <span key={day} className='rounded-row bg-surface' />
                  ))}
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
      <TitleBone
        words='Accounts'
        className='max-wide:text-[length:var(--text-title-beside-sign)]'
      />
    </div>
    <div className='-mr-1.5 ml-auto flex shrink-0 items-center gap-3'>
      <AddButton />
    </div>
  </>
);

const RANGES = ['3M', '1Y', 'All'];

const accounts: OpeningPage = {
  phoneHeader: accountsTitle,
  content: (
    <PageFrame className='mb-6'>
      <PageColumns
        main={
          <>
            <TitleInPage>{accountsTitle}</TitleInPage>
            <div className='@container'>
              <div className='flex min-h-link items-center font-text text-delta'>
                <WordBone words='Total balance' />
              </div>
              <Total />
              <Delta />
              <ChartBones />
              <DayLine />
              <Tabs label='Range' value='' onValueChange={nothing} items={tabsOf(RANGES)} />
              <div className='mt-6'>
                <RowBones largeMark count={3} />
              </div>
            </div>
          </>
        }
      />
    </PageFrame>
  ),
};

const settingsList = (
  <>
    <div className='flex min-h-13.5 items-center gap-x-3.5 py-2 wide:gap-x-3 wide:py-1.5'>
      <LineBone className='size-avatar' />
      <span className='font-text text-nav-title'>
        <WordBone words='user@example.com' />
        <span className='mt-0.75 block text-detail max-wide:hidden'>
          <WordBone words='Profile' />
        </span>
      </span>
    </div>
    {SETTINGS_GROUPS.map(({label, sections}) => (
      <div key={label} className='mt-6 font-text'>
        <div className='pb-1.5 text-group'>
          <WordBone words={label} />
        </div>
        {sections.map((section) => (
          <PlaceRow key={section.key} words={section.label} />
        ))}
      </div>
    ))}
  </>
);

const back = (
  <Button variant='text' tone='ink' icon={<ArrowLeft />}>
    <WordBone words='Home' />
  </Button>
);

const settingsPage = (isSection: boolean): OpeningPage => ({
  phoneHeader: back,
  content: (
    <PageFrame className='mb-10'>
      <div className='wide:hidden'>
        <TabletRow>{back}</TabletRow>
        <TitleBone words={isSection ? 'Section' : 'Settings'} />
        {!isSection && <div className='mt-3'>{settingsList}</div>}
      </div>
      <div className='max-wide:hidden'>
        {back}
        <div className='mt-3 grid grid-cols-[minmax(--spacing(58),--spacing(70))_minmax(0,1fr)] items-start'>
          <div className='pr-columns'>
            <TitleBone words='Settings' />
            <div className='mt-2 pb-4'>{settingsList}</div>
          </div>
          <div className='self-stretch border-l border-rule pl-columns'>
            <TitleBone words='Section' />
          </div>
        </div>
      </div>
    </PageFrame>
  ),
});

function accessPage(title: string, passwordAction?: string) {
  return (
    <StepSheet
      top={
        <>
          <WordmarkPicture />
          <WordBone words='Help' />
        </>
      }
    >
      <div className='step-columns step-ends'>
        <div className='step-lead'>
          <div className='step-ribbon step-ribbon-gives-way'>
            <Ribbon look='edge' />
          </div>
          <div data-part='title' className={STEP_TITLE}>
            <WordBone words={title} />
          </div>
        </div>
        <div className='step-body'>
          <div className='flex flex-col gap-5.25'>
            <FieldBones words='Email' />
            <FieldBones words='Password' action={passwordAction} />
          </div>
          <FormMessage message={null} />
          <div className='min-h-input rounded-action bg-surface' />
        </div>
      </div>
    </StepSheet>
  );
}

export const OPENING_PAGES: Record<Exclude<OpeningKind, 'login' | 'signup'>, OpeningPage> = {
  home,
  transactions,
  trends,
  upcoming,
  accounts,
  settings: settingsPage(false),
  section: settingsPage(true),
  app: {content: null},
};

export const ACCESS_PAGES = {
  login: accessPage('Log in to Wisp', 'Forgot your password?'),
  signup: accessPage('Create your account'),
};
