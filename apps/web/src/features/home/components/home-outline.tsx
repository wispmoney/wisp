import type {ReactNode} from 'react';

import {PageColumns} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {Outline} from '@/components/shared/outline';
import type {OutlineLook} from '@/components/shared/use-outline';
import {usePickedDay} from '@/hooks/use-picked-day';

import type {HomePeriod} from '../hooks/use-home-period';
import {sectionColumns} from '../utils/section-columns';
import {USUAL_COUNTS, latestRows} from '../utils/section-counts';
import type {HomeSectionKey} from '../utils/section-names';
import {BalanceColumn} from './balance-summary';
import {CountedRange} from './counted-range';
import {LoadingSection} from './home-section';
import {HomeMessage, HomeStack} from './home-stack';
import {AllTransactionsLink} from './latest-transactions';
import {SpendingPanel} from './spending-panel';

type OutlineProps = {look: OutlineLook; message: ReactNode; now: number; chosen: HomePeriod};

export function HomeOutline({look, message, now, chosen}: OutlineProps) {
  const wide = useWide();
  const {main, side} = sectionColumns(wide);
  const sectionOf = (part: HomeSectionKey) => {
    if (part === 'needs') return null;
    const counts = {
      categories: USUAL_COUNTS.categories,
      standsOut: USUAL_COUNTS.standsOut,
      coming: USUAL_COUNTS.due,
      latest: latestRows(wide),
    };
    return (
      <LoadingSection
        key={part}
        part={part}
        count={counts[part]}
        note={part === 'categories' && <CountedRange isLoading period={chosen.asked} />}
        action={part === 'latest' && <AllTransactionsLink search={{}} />}
      />
    );
  };
  return (
    <PageColumns
      sideScrolls
      sideLabel={null}
      main={
        <>
          <HomeMessage>{message}</HomeMessage>
          <Outline look={look}>
            <HomeStack>
              <OutlinedSpending chosen={chosen} />
              {main.map(sectionOf)}
            </HomeStack>
          </Outline>
        </>
      }
      side={
        wide && (
          <Outline look={look}>
            <HomeStack>
              <BalanceColumn
                connections={undefined}
                failure={undefined}
                now={now}
                accounts={{total: 0, hasDay: true, count: USUAL_COUNTS.accounts, height: 0}}
              />
              {side.map(sectionOf)}
            </HomeStack>
          </Outline>
        )
      }
    />
  );
}

const NO_NAMES = () => '';

function OutlinedSpending({chosen: {asked, calendar}}: {chosen: HomePeriod}) {
  return (
    <SpendingPanel
      {...calendar}
      period={asked}
      search={{}}
      pace={undefined}
      shown={undefined}
      unscoped={undefined}
      firstDate={undefined}
      missing={undefined}
      remembersAs={{notes: 'notesRoom', delta: 'deltaRoom'}}
      rooms={{}}
      room={[]}
      periodDays={undefined}
      counted={undefined}
      pickedDay={usePickedDay(undefined)}
      isRoomKnown
      reachable={[]}
      startedAccounts={[]}
      fallbackCurrency='EUR'
      failure={undefined}
      names={NO_NAMES}
    />
  );
}
