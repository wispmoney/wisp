import type {BankConnection, DataCoverageAccount} from '@wisp/contracts';
import type {Ref} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {Total, TotalBone} from '@/components/core/total';
import {useIsOutline} from '@/components/shared/use-outline';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {FigureBesideReset, Reason} from '@/features/banking/components/figure-beside-reset';
import {type Money, accountBalance} from '@/features/banking/utils/account-groups';
import {lacksRateFor, noTotal} from '@/features/banking/utils/missing-rates';
import {longestFigure} from '@/features/banking/utils/reading-days';
import {
  type ScopeNotes,
  heldBackNote,
  reachableNotes,
  shownNotes,
} from '@/features/banking/utils/scope-notes';
import {useLocalDate} from '@/hooks/use-local-date';
import type {PickedDay} from '@/hooks/use-picked-day';
import {longestOf, smallCents} from '@/utils/figure-text';

import type {BalanceRange} from '../utils/balance-range';
import {shownAccounts, whyNoTotal} from '../utils/missing-total';
import {useBalanceOverTime} from './use-balance-over-time';

const PART = 'total-balance';
const HELD_BACK =
  'min-h-control content-center font-text text-control wrap-anywhere text-ink-quiet';

type TotalSectionProps = {
  connections: BankConnection[] | undefined;
  total: Money | null | undefined;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  pickedDay: PickedDay;
  figureRef?: Ref<HTMLDivElement>;
  covered?: DataCoverageAccount[];
};

export function TotalSection({
  connections = [],
  total,
  range,
  onRange,
  pickedDay,
  figureRef,
  covered = [],
}: TotalSectionProps) {
  const today = useLocalDate();
  const isLoading = total === undefined;
  const isOutline = useIsOutline();
  const shown = shownAccounts(connections);
  const names = useAccountNames();
  const {
    scope,
    day,
    days,
    reading,
    label,
    isPicked,
    isLoading: isLineLoading,
    delta,
    line,
  } = useBalanceOverTime({
    part: PART,
    subject: 'Total balance',
    range,
    onRange,
    pickedDay,
    now: total ? {cents: Math.round(total.amount * 100), currency: total.currency} : undefined,
    counted: shown.map(({account}) => ({
      id: account.id,
      currency: account.currency,
      amountNow: accountBalance(account)?.amount ?? null,
    })),
    isWaiting: isLoading,
  });
  const currenciesOf = (ids: string[]) =>
    shown.flatMap(({account}) => (ids.includes(account.id) ? account.currency : []));
  const reason = () => {
    if (!day) return total === null ? whyNoTotal(shown, today) : undefined;
    return day.lacksRate ? noTotal(lacksRateFor(currenciesOf(day.accountsWithoutRate))) : undefined;
  };
  const why = reason();
  const figure = () => {
    if (isLoading) return <TotalBone />;
    if (why) return <Reason>{why}</Reason>;
    return (
      <Total
        amount={reading.cents === null ? null : reading.cents / 100}
        currency={reading.currency!}
        longest={
          day &&
          longestOf([
            longestFigure(reading.currency, days),
            ...(total ? [smallCents(total.amount, total.currency)] : []),
          ])
        }
      />
    );
  };
  const heldBack = (notes: ScopeNotes | undefined) =>
    notes && heldBackNote(notes, (id) => names.get(id) ?? 'An account', today);
  const expected = heldBack(reachableNotes(covered, undefined, today)[0]);
  const note = heldBack(scope && shownNotes(scope, null, undefined));
  return (
    <section
      aria-label='Total balance'
      aria-busy={(!isOutline && (isLoading || isLineLoading)) || undefined}
      data-opener-part={PART}
      className='@container'
      data-testid='accounts-total'
    >
      <h2 className='flex min-h-link items-center font-text text-delta text-ink-quiet'>
        <HoldRoom as='text' room={['Total balance on 28 Sep 2025']}>
          {label}
        </HoldRoom>
      </h2>
      <div ref={figureRef} className='grid min-h-reading items-center'>
        <FigureBesideReset isPicked={isPicked} onReset={pickedDay.reset}>
          <p>{figure()}</p>
        </FigureBesideReset>
      </div>
      {delta}
      {line}
      <HoldRoom
        room={[
          expected && (
            <p key='expected' className={HELD_BACK}>
              {expected}
            </p>
          ),
        ]}
      >
        {note && <p className={HELD_BACK}>{note}</p>}
      </HoldRoom>
    </section>
  );
}
