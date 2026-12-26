import {useRouter} from '@tanstack/react-router';
import {OPERATOR_ERROR_COPY, type OperatorErrorCode} from '@wisp/contracts';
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
import {type ReadOfData, useHeldFailure} from '@/hooks/use-held-failure';
import {useInOrder} from '@/hooks/use-in-order';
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
import {ReturningSection, SourcesSection, WeeklySection} from './account-sections';
import {OperatorControls} from './operator-controls';
import {AiSpendSection, BanksSection, SpeedSection} from './operator-panels';
import type {SectionPlace} from './stats-section';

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
  const failure = useHeldFailure(query);
  const data = query.data as Query['data'];
  return {data, failure, error: query.error, isSettled: Boolean(data ?? failure)};
}

function Stats() {
  const stats = useRead(useOperatorStats());
  const aiSpend = useRead(useOperatorAiSpend());
  const banks = useRead(useOperatorBanks());
  const speed = useRead(useOperatorWebVitals());
  const settings = useRead(useOperatorSettings());
  const changes = useRead(useOperatorChanges());
  const reads = [stats, aiSpend, banks, speed, settings, changes];
  const isOpen = useInOrder(
    'stats',
    reads.map(({isSettled}) => isSettled),
  );
  const place = (section: number): SectionPlace => {
    if (isOpen(section)) return 'open';
    return section === 0 || isOpen(section - 1) ? 'next' : 'later';
  };

  const refusal = reads.map(({error}) => operatorRefusal(error)).find((code) => code !== null);
  if (refusal) return <Refusal code={refusal} />;
  const failures = reads.flatMap(({failure}) => failure ?? []);
  if (failures.length === reads.length)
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

  return (
    <>
      <p role='status' className='sr-only'>
        {isOpen(reads.length - 1) ? '' : 'Loading the stats'}
      </p>
      <CountedOn day={stats.data?.asOf} isOpen={isOpen(0)} />
      <WeeklySection read={stats} place={place(0)} />
      {!stats.failure && (
        <>
          <ReturningSection read={stats} place={place(0)} />
          <SourcesSection read={stats} place={isOpen(0) ? 'open' : 'later'} />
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

function CountedOn({day, isOpen}: {day: string | undefined; isOpen: boolean}) {
  const dated = (of: string) =>
    `Counts on ${format(parseCalendarDate(of), 'd MMMM yyyy')}. ${LEFT_OUT}`;
  return (
    <div className='max-w-[70ch] pt-2 font-text text-meta text-pretty text-ink-quiet'>
      <HoldRoom room={[dated(LONGEST_DAY)]}>{isOpen && (day ? dated(day) : LEFT_OUT)}</HoldRoom>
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
