import {ChevronDown, ChevronLeft, ChevronRight, Plus} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FIELD_LOOK} from '@/components/core/field';
import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton} from '@/components/core/icon-button';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {PAGE_TITLE, PHONE_ROW, TITLE_ROW} from '@/components/core/page-look';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import {TotalBone} from '@/components/core/total';
import {PHONE_HEADER} from '@/components/shared/layout/phone-frame-look';
import {PROFILE} from '@/components/shared/layout/profile-look';
import {DayLine, type LineRoom} from '@/features/banking/components/day-line';
import {FigureBesideReset} from '@/features/banking/components/figure-beside-reset';
import {ReasonRoom} from '@/features/banking/components/period-reading';
import {PeriodRoom} from '@/features/banking/components/period-stepper';
import {DELTA, DeltaBone, DeltaRoom} from '@/features/banking/components/spending-comparison';
import {againstOf} from '@/features/banking/utils/against';
import {noTotal} from '@/features/banking/utils/missing-rates';
import {comparisonOf, shortName, shownPeriod} from '@/features/banking/utils/shown-period';
import {LeftOverRoom} from '@/features/trends/components/in-and-out';
import {ReportDelta} from '@/features/trends/components/report-frame';
import {missingRateRooms} from '@/features/trends/utils/missing-rate-rooms';
import {cn} from '@/utils/cn';

import {CALENDAR} from './opening-calendar';

export const TitleBone = ({words, look = PAGE_TITLE}: {words: string; look?: string}) => (
  <h1 data-part='title' className={`font-display-late ${look}`}>
    <WordBone words={words} />
  </h1>
);

export const Circle = ({className}: {className?: string}) => (
  <span data-part='profile' className={cn(PROFILE, className)} />
);

export const AddButton = ({className}: {className?: string}) => (
  <IconButton label='Add data' icon={<Plus />} className={className} />
);

export type OpeningPage = {phoneHeader?: ReactNode; content: ReactNode};

export const PhoneHeader = ({children}: {children: ReactNode}) => (
  <header className={PHONE_HEADER}>
    <div data-frame-row='' className={PHONE_ROW}>
      {children}
    </div>
  </header>
);

export const TabletRow = ({children}: {children: ReactNode}) => (
  <div className={cn(PHONE_ROW, 'max-md:hidden')}>{children}</div>
);

export const TitleInPage = ({children}: {children: ReactNode}) => (
  <>
    <TabletRow>{children}</TabletRow>
    <div className={cn(TITLE_ROW, 'max-wide:hidden')}>{children}</div>
  </>
);

const {today} = CALENDAR;
const month = shownPeriod({}, CALENDAR);

export const StepperBones = () => (
  <div className='flex items-center max-wide:-ml-step-bleed'>
    <IconButton data-part='previous' label='Previous' icon={<ChevronLeft />} variant='step' />
    <Button variant='period' trailingIcon={<ChevronDown />}>
      <span className='max-wide:hidden'>
        <PeriodRoom wide period={month} today={today}>
          <WordBone words={month.name} />
        </PeriodRoom>
      </span>
      <span className='wide:hidden'>
        <PeriodRoom wide={false} period={month} today={today}>
          <WordBone words={shortName(month)} />
        </PeriodRoom>
      </span>
    </Button>
    <IconButton label='Next' icon={<ChevronRight />} variant='step' />
  </div>
);

const LINES = ['first', 'second', 'third', 'fourth'];

export const ChartBones = () => (
  <div className='relative mb-chart-after flex h-chart flex-col justify-between'>
    {LINES.map((line) => (
      <span key={line} className='border-t border-rule' />
    ))}
    <span className='absolute inset-x-0 top-[calc(100%+var(--spacing-tick-gap))] flex h-[1lh] justify-between text-tick'>
      {LINES.slice(1).map((date) => (
        <WordBone key={date} className='w-9' />
      ))}
    </span>
  </div>
);

export const Total = ({room = []}: {room?: ReactNode[]}) => (
  <div className='grid min-h-reading items-center'>
    <HoldRoom room={room}>
      <FigureBesideReset>
        <TotalBone />
      </FigureBesideReset>
    </HoldRoom>
  </div>
);

export const Delta = ({room}: {room: ReactNode}) => (
  <HoldRoom room={[room]}>
    <div className={DELTA}>
      <DeltaBone />
    </div>
  </HoldRoom>
);

export const SpendingDeltaRoom = () => (
  <DeltaRoom
    today={today}
    room={[]}
    startedAccounts={[]}
    currency='EUR'
    names={String}
    against={againstOf(month, comparisonOf(undefined, month), CALENDAR)}
  />
);

const ACCOUNT = 'Current account';

const REPORT = {
  today,
  calendar: CALENDAR,
  period: month,
  choice: {accounts: undefined, period: undefined},
  pace: undefined,
  notes: {
    accountNames: new Map([['', ACCOUNT]]),
    names: () => ACCOUNT,
    room: [],
    unscoped: undefined,
    startedAccounts: [],
  },
  fallbackCurrency: 'EUR',
  currencies: new Map(),
  compare: undefined,
  onCompare: () => undefined,
};

export const ReportTotal = () => (
  <Total
    room={[
      <LeftOverRoom key='left-over' {...REPORT} />,
      ...missingRateRooms(REPORT).map((reason) => (
        <ReasonRoom key={reason} words={noTotal(reason)} />
      )),
    ]}
  />
);

export const ReportDeltaBones = () => (
  <ReportDelta figures={REPORT}>
    <div className={DELTA}>
      <DeltaBone />
    </div>
  </ReportDelta>
);

export const DayLineBones = ({title, ...room}: LineRoom & {title: string}) => (
  <DayLine
    {...room}
    currency='EUR'
    link={<WordBone className='w-40 text-link' />}
    table={
      <Button variant='text' data-part='days'>
        <WordBone words={title} />
      </Button>
    }
  />
);

export const Section = ({
  words,
  rows,
  hasBar = false,
}: {
  words: string;
  rows: number;
  hasBar?: boolean;
}) => (
  <div>
    <SectionHeading title={<WordBone words={words} />} />
    {hasBar && (
      <div className='pt-1 pb-2'>
        <LineBone className='h-share-bar w-full' />
      </div>
    )}
    <RowBones count={rows} />
  </div>
);

export const Balance = () => (
  <FigureRoom
    longest={{text: '€10,000.00', cents: 2}}
    className='flex [--figure-beside:--spacing(3)]'
  >
    <span className='flex min-h-control min-w-0 flex-col justify-center pr-3 font-text'>
      <small className='flex text-detail'>
        <WordBone className='w-24' />
      </small>
      <strong className='flex'>
        <Figure size='portfolio' longest={{text: '€10,000.00', cents: 2}}>
          <WordBone className='w-[4.5em]' />
        </Figure>
      </strong>
    </span>
  </FigureRoom>
);

export const Stat = () => (
  <div>
    <span className='flex h-full min-h-stat flex-col justify-end font-text @stat:flex-row @stat:items-center @stat:justify-start @stat:gap-x-3.5'>
      <span className='text-control'>
        <WordBone className='w-24' />
      </span>
      <Figure size='stat' longest={{text: '€10,000.00'}} className='mt-1.5 @stat:mt-0'>
        <WordBone className='w-[4em]' />
      </Figure>
    </span>
  </div>
);

export const FieldBones = ({words, action}: {words: string; action?: string}) => (
  <div className='font-text text-field-label'>
    <div className='flex items-end gap-x-3'>
      <span className='flex-1 pb-1.5'>
        <WordBone words={words} />
      </span>
      {action && (
        <span className='flex h-label-row items-end pb-1.5 text-link'>
          <WordBone words={action} />
        </span>
      )}
    </div>
    <div data-part='field' className={cn(FIELD_LOOK, 'min-h-field')} />
  </div>
);
