import {useEffect, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {LoadingRows} from '@/components/shared/list-section';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {AccountMark} from '@/features/banking/components/account-mark';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {type KeptRoom, useSettledRoom} from '@/hooks/use-kept-room';
import {formatMoney} from '@/utils/money';

import {useBalance} from '../api/report-reads';
import {balanceInterval} from '../utils/balance-days';
import {rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import {BreakdownPlace, BreakdownSection, type ReportFigures} from './report-frame';
import {BreakdownText, ReportRows} from './report-rows';

const NAME = 'By account';

export function AccountBalances({
  figures: {today, period, choice, round, isTogether, isPeriodKnown, notes},
  columns,
  room,
}: {
  figures: ReportFigures;
  columns: HTMLElement | null;
  room: KeptRoom;
}) {
  const {data: answer, read} = useBalance(today, choice, balanceInterval(period));
  const known = isPeriodKnown ? answer : undefined;
  const failure = useHeldFailure(read, {scope: round, section: {missing: !known, reads: []}});
  const names = useReportAccounts();
  const [{accounts: remembered}] = useState(trendsRows);
  const latest = known?.latest;
  const count = latest?.accounts.length ?? 0;
  useEffect(() => {
    if (count > 0) rememberTrendsRows({accounts: count});
  }, [count]);

  const hasNames = Boolean(names.accounts ?? names.failure);
  const section = useRef<HTMLElement>(null);
  useSettledRoom(room, columns, {
    isSettled: !isTogether && (known ? hasNames : Boolean(failure)),
    answer: round,
    start: section,
  });

  const rows = () => {
    if (!known && failure)
      return <BreakdownText>Your accounts appear once your balance loads.</BreakdownText>;
    if (!known || !hasNames)
      return <LoadingRows label='Loading your accounts' count={remembered} />;
    if (!latest) return <BreakdownText>No balance for {period.name} yet.</BreakdownText>;
    const counted = [...latest.accounts].sort(
      (one, other) => Number(other.balance ?? 0) - Number(one.balance ?? 0),
    );
    return (
      <>
        {names.failure && (
          <FailedLoad
            size='line'
            title="Couldn't load your accounts' names and currencies"
            failure={names.failure}
          />
        )}
        <ReportRows
          items={counted}
          rowOf={({id, balance, ownBalance}) => {
            const account = names.accounts?.find((one) => one.id === id);
            const converted =
              balance === null ? undefined : formatMoney(Number(balance), known.baseCurrency);
            const own =
              account && ownBalance !== null
                ? formatMoney(Number(ownBalance), account.currency)
                : undefined;
            const isConverted = own !== undefined && account?.currency !== known.baseCurrency;
            return {
              key: id,
              label: account?.name ?? notes.names(id),
              detail: account?.bankName ?? undefined,
              mark: <AccountMark account={account ?? {bankName: null}} />,
              amount: own ?? converted ?? 'Not known',
              secondValue: isConverted ? converted : undefined,
              link: {to: '/accounts', search: {accountId: id}},
            };
          }}
        />
      </>
    );
  };
  return (
    <BreakdownPlace columns={columns} label={NAME} isTogether={isTogether} count={remembered}>
      <BreakdownSection ref={section} name={NAME} scrollsAs={`${NAME} ${round}`}>
        {rows()}
      </BreakdownSection>
    </BreakdownPlace>
  );
}
