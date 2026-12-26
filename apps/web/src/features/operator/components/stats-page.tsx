import {useRouter} from '@tanstack/react-router';
import {
  OPERATOR_ERROR_COPY,
  type OperatorAiSpend,
  type OperatorBanks,
  type OperatorChanges,
  type OperatorControlSettings,
  type OperatorErrorCode,
  type OperatorStats,
  type OperatorWebVitals,
} from '@wisp/contracts';
import {format} from 'date-fns';
import {ArrowLeft, LockKeyhole} from 'lucide-react';

import {Button, ButtonLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton} from '@/components/core/icon-button';
import {PageFrame, TitleRow} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {StateBlock} from '@/components/core/state-block';
import {useWide} from '@/components/core/use-wide';
import {type Failure, type ReadOfData, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useLogOut} from '@/hooks/use-logout';
import {parseCalendarDate} from '@/utils/month';

import {
  useOperatorAiSpend,
  useOperatorBanks,
  useOperatorChanges,
  useOperatorSettings,
  useOperatorWebVitals,
} from '../api/use-operator-panels';
import {operatorRefusal, useOperatorStats} from '../api/use-operator-stats';
import {useInPlace} from '../hooks/use-in-place';
import {ReturningSection, SourcesSection, WeeklySection} from './account-sections';
import {OperatorControls} from './operator-controls';
import {AiSpendSection, BanksSection, SpeedSection} from './operator-panels';
import type {SectionPlace, SectionRead} from './stats-section';

export function StatsPage() {
  const wide = useWide();
  const router = useRouter();
  const goBack = () => {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({to: '/settings', replace: true});
  };
  const title = <PageTitle>Stats</PageTitle>;
  return (
    <PageFrame
      className='mb-6'
      phoneRow={
        !wide && (
          <>
            <IconButton variant='soft' label='Back' icon={<ArrowLeft />} onClick={goBack} />
            {title}
          </>
        )
      }
    >
      {wide && <TitleRow>{title}</TitleRow>}
      <Stats />
    </PageFrame>
  );
}

function useRead<Query extends ReadOfData>(query: Query) {
  const failure = useHeldFailure(query, {countsFailedRefresh: true});
  const data = query.data as Query['data'];
  return {data, failure, error: query.error};
}

const isSettled = ({data, failure}: SectionRead<unknown>) => Boolean(data ?? failure);
const stateOf = ({data, failure}: SectionRead<unknown>) =>
  `${data === undefined ? 'missing' : 'here'} ${failure ? 'failed' : ''}`;

function Stats() {
  const stats = useRead(useOperatorStats());
  const aiSpend = useRead(useOperatorAiSpend());
  const banks = useRead(useOperatorBanks());
  const speed = useRead(useOperatorWebVitals());
  const settings = useRead(useOperatorSettings());
  const changes = useRead(useOperatorChanges());
  const isInTime = useIsInTime('visit');
  const reads = {stats, aiSpend, banks, speed, settings, changes};
  const states = Object.values(reads).map(stateOf);
  const shown = useInPlace({reads, isInTime}, [...states, isInTime].join());
  return <Sections {...shown} />;
}

type Reads = {
  stats: SectionRead<OperatorStats>;
  aiSpend: SectionRead<OperatorAiSpend>;
  banks: SectionRead<OperatorBanks>;
  speed: SectionRead<OperatorWebVitals>;
  settings: SectionRead<OperatorControlSettings>;
  changes: SectionRead<OperatorChanges>;
};

function Sections({
  reads,
  isInTime,
}: {
  reads: Reads & Record<keyof Reads, {error: unknown}>;
  isInTime: boolean;
}) {
  const {stats, aiSpend, banks, speed, settings, changes} = reads;
  const all = [stats, aiSpend, banks, speed, settings, changes];
  const place = (section: number): SectionPlace => {
    if (isInTime && !all.slice(0, section).every(isSettled)) return 'later';
    return isSettled(all[section]) ? 'open' : 'next';
  };

  const refusal = all.map(({error}) => operatorRefusal(error)).find((code) => code !== null);
  if (refusal) return <Refusal code={refusal} />;
  const failures = all.flatMap(({data, failure}) => (data === undefined && failure) || []);
  if (failures.length === all.length)
    return (
      <FailedLoad
        size='page'
        title="Couldn't load the stats"
        failure={{
          error: failures[0].error,
          retry: () => Promise.all(failures.map((failure) => failure.retry())),
        }}
      />
    );

  const hasStatsFailed = !stats.data && stats.failure;
  const counts = {data: stats.data, failure: undefined};
  return (
    <>
      <p role='status' className='sr-only'>
        {all.every(isSettled) ? '' : 'Loading the stats'}
      </p>
      <CountedOn day={stats.data?.asOf} failure={stats.failure} />
      <WeeklySection read={stats} place={place(0)} />
      {!hasStatsFailed && (
        <>
          <ReturningSection read={counts} place={place(0)} />
          <SourcesSection
            read={counts}
            place={isInTime && !isSettled(stats) ? 'later' : place(0)}
          />
        </>
      )}
      <AiSpendSection read={aiSpend} place={place(1)} />
      <BanksSection read={banks} place={place(2)} />
      <SpeedSection read={speed} place={place(3)} />
      <OperatorControls settings={settings} changes={changes} places={[place(4), place(5)]} />
    </>
  );
}

const LONGEST_DAY = '2026-09-30';

const LEFT_OUT =
  'Accounts marked not counted are left out. Deleted accounts still count through their anonymous tally.';

function CountedOn({day, failure}: {day: string | undefined; failure: Failure | undefined}) {
  const long = (of: string) => format(parseCalendarDate(of), 'd MMMM yyyy');
  const dated = (of: string) => `Counts on ${long(of)}. ${LEFT_OUT}`;
  const words = () => {
    if (!day) return failure && LEFT_OUT;
    if (!failure) return dated(day);
    const title = `Couldn't update the counts of ${long(day)}`;
    return <FailedLoad size='line' isInRow title={title} failure={failure} />;
  };
  return (
    <div className='max-w-[70ch] pt-2 font-text text-meta text-pretty text-ink-quiet'>
      <HoldRoom room={[dated(LONGEST_DAY)]}>{words()}</HoldRoom>
    </div>
  );
}

function Refusal({code}: {code: OperatorErrorCode}) {
  const {logOut, isPending} = useLogOut();
  const {title, description} = OPERATOR_ERROR_COPY[code];
  return (
    <div className='mx-auto max-w-message'>
      <StateBlock
        announced
        icon={<LockKeyhole />}
        title={title}
        detail={description}
        action={
          <>
            {code === 'operator_two_factor_off' && (
              <ButtonLink to='/settings/security' width='content'>
                Open Security
              </ButtonLink>
            )}
            {code === 'operator_two_factor_session' && (
              <Button width='content' busy={isPending} onClick={() => void logOut()}>
                Log out
              </Button>
            )}
          </>
        }
      />
    </div>
  );
}
