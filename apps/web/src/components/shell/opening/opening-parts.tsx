import {ChevronDown, ChevronLeft, ChevronRight, Plus, Settings, SquareCheck} from 'lucide-react';
import type {ReactNode} from 'react';

import {ChartRoom} from '@/components/charts/plot-frame';
import {Button} from '@/components/core/button';
import {FIELD_LOOK} from '@/components/core/field';
import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton, PlaceMark} from '@/components/core/icon-button';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {PAGE_TITLE, PHONE_ROW, TITLE_ROW, roomInAnyFont} from '@/components/core/page-look';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import {TotalBone} from '@/components/core/total';
import {PHONE_HEADER} from '@/components/shared/layout/phone-frame-look';
import {DayLine, type LineRoom} from '@/features/banking/components/day-line';
import {FigureBesideReset} from '@/features/banking/components/figure-beside-reset';
import {ReasonRoom} from '@/features/banking/components/period-reading';
import {PeriodRoom} from '@/features/banking/components/period-stepper';
import {DELTA, DeltaBone, DeltaRoom} from '@/features/banking/components/spending-comparison';
import {againstOf} from '@/features/banking/utils/against';
import {noTotal} from '@/features/banking/utils/missing-rates';
import {comparisonOf, shortName, shownPeriod} from '@/features/banking/utils/shown-period';
import {STAT, StatPair, StatParts, StatRoom} from '@/features/home/components/stat-parts';
import {LeftOverRoom} from '@/features/trends/components/in-and-out';
import {ReportDelta} from '@/features/trends/components/report-frame';
import {missingRateRooms} from '@/features/trends/utils/missing-rate-rooms';
import {cn} from '@/utils/cn';

import {CALENDAR} from './opening-calendar';

export const TitleBone = ({words, look = PAGE_TITLE}: {words: string; look?: string}) => (
  <h1 data-part='title' style={roomInAnyFont(words)} className={`font-display ${look}`}>
    <WordBone words={words} />
  </h1>
);

export const ToDoMark = () => <IconButton label='To do' icon={<SquareCheck />} />;

export const SettingsMark = () => (
  <IconButton data-part='settings' label='Settings' icon={<Settings />} mark={<PlaceMark />} />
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

export const ChartBones = () => (
  <>
    <div className='wide:hidden'>
      <ChartRoom loadingIn='EUR' isWide={false} />
    </div>
    <div className='max-wide:hidden'>
      <ChartRoom loadingIn='EUR' isWide />
    </div>
  </>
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

export const Delta = ({room, isBalance}: {room: ReactNode; isBalance?: boolean}) => (
  <HoldRoom room={[room]}>
    <div className={DELTA}>
      <DeltaBone isBalance={isBalance} />
    </div>
  </HoldRoom>
);

export const SpendingDeltaRoom = () => (
  <DeltaRoom
    today={today}
    room={[]}
    startedAccounts={[]}
    missingRooms={[]}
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
    missingRooms: [],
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
  <FigureRoom longest={{text: '€10,000.00', cents: 2}} className='flex'>
    <span className='flex min-h-control min-w-0 flex-col justify-center font-text'>
      <small className='flex h-lh flex-wrap overflow-hidden text-detail'>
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

const STAT_ROOM = {text: '€10,000.00'};

const Stat = () => (
  <StatRoom icon={<span className='size-4 shrink-0' />} widest={STAT_ROOM}>
    <span data-part='stat' className={STAT}>
      <StatParts label={<WordBone className='w-24' />} longest={STAT_ROOM}>
        <WordBone className='w-[4em]' />
      </StatParts>
    </span>
  </StatRoom>
);

export const StatBones = () => (
  <StatPair longest={STAT_ROOM}>
    <Stat />
    <Stat />
  </StatPair>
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
