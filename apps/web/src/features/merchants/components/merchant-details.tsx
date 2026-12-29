import {useQuery} from '@tanstack/react-query';
import {MERCHANT_ERROR_COPY, type MerchantGroup} from '@wisp/contracts';
import {FileQuestion} from 'lucide-react';
import {type ComponentProps, type MouseEvent, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure} from '@/components/core/figure';
import {Fold} from '@/components/core/fold';
import {HoldRoom} from '@/components/core/hold-room';
import {SteadyIdentity, SteadyIdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {PropertyGroup, PropertyRow, SteadyPropertyRow} from '@/components/core/property-row';
import {RowBones} from '@/components/core/row-bones';
import {StateBlock} from '@/components/core/state-block';
import {StepMovement} from '@/components/core/step-movement';
import {FIRST_PANEL_ROWS, usePanelPayments} from '@/features/banking/api/use-panel-payments';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {PanelPayments} from '@/features/banking/components/panel-payments';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {
  useFiguresCurrencyAccepted,
  useKnownCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import type {PageLink} from '@/hooks/use-opener';
import {withoutIbans} from '@/utils/account-numbers';
import {errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';
import {longestOf} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';
import {roomToStay} from '@/utils/page-scroller';
import {scrollerOf} from '@/utils/scroller-of';

import {merchantQueryOptions} from '../api/use-get-merchant';
import {useGetMerchantTransactions} from '../api/use-get-merchant-transactions';
import {type MerchantPeriodsRead, useMerchantPeriods} from '../hooks/use-merchant-periods';
import {useLeaveMerchant, useMerchantPlace} from '../hooks/use-merchant-place';
import {firstFacts, merchantFacts, merchantTotal, statementNames} from '../utils/merchant-facts';
import type {MerchantInterval} from '../utils/merchant-periods';
import {MerchantOverTime, MerchantPeriodsTable, OverTimeBones} from './merchant-over-time';

type MerchantDetailsProps = {
  id: string;
  isTable?: boolean;
  onTable?: (interval: MerchantInterval) => void;
  currentTransactionId?: string;
  onPressTransaction?: (id: string, event: MouseEvent) => void;
};

export function MerchantDetails({
  id,
  isTable = false,
  onTable,
  currentTransactionId,
  onPressTransaction,
}: MerchantDetailsProps) {
  const query = useQuery(merchantQueryOptions(id));
  const failure = useHeldFailure(query);
  const accepted = useFiguresCurrencyAccepted();
  const merchant = query.data && accepted(query.data.baseCurrency) ? query.data : undefined;
  const place = useMerchantPlace(onPressTransaction ? undefined : id);
  const periods = useMerchantPeriods(id, merchant, place);
  const payments = usePanelPayments(useGetMerchantTransactions(id), place?.listed);
  const main = useKnownCurrency();
  const {root, leave} = useLeaveMerchant(
    {
      id,
      listed: Math.max(FIRST_PANEL_ROWS, payments.listed.length),
      interval: periods.interval,
      picked: periods.pickedStart,
    },
    place,
    merchant !== undefined &&
      (payments.listed.length > 0 || payments.failure !== undefined) &&
      (!periods.isShown || periods.bars !== undefined || periods.failure !== undefined),
  );

  const [minHeight, setMinHeight] = useState<number>();
  const change = (interval: MerchantInterval) => {
    setMinHeight(roomToStay(root.current, scrollerOf(root.current!)));
    periods.change(interval);
  };

  if (failure) return <MerchantUnavailable failure={failure} />;
  if (!merchant)
    return (
      <MerchantBones
        interval={periods.interval}
        currency={(main !== 'loading' && main?.currency) || 'EUR'}
      />
    );
  const linkTo = (transactionId?: string): PageLink => ({
    to: '/transactions',
    search: {merchantGroup: id, transactionId},
  });
  const facts = merchantFacts(merchant);
  const names = statementNames(merchant);
  return (
    <StepMovement step={isTable ? 'table' : 'details'} place={isTable ? 1 : 0}>
      {isTable ? (
        <MerchantPeriodsTable merchant={merchant} periods={periods} />
      ) : (
        <div
          ref={root}
          className='flex flex-col'
          style={{minHeight}}
          onClickCapture={onPressTransaction ? undefined : leave}
        >
          <MerchantTotal merchant={merchant} read={periods.read} />
          {facts.length > 0 && (
            <PropertyGroup data-facts=''>
              {facts.map(({label, value, longest, isIncome}) => (
                <SteadyPropertyRow
                  key={label}
                  label={label}
                  longest={longest && <FactValue>{longest}</FactValue>}
                  value={<FactValue isIncome={isIncome}>{value}</FactValue>}
                />
              ))}
            </PropertyGroup>
          )}
          {names.length > 1 && <StatementNames names={names} />}
          {periods.isShown && (
            <MerchantOverTime
              merchant={merchant}
              periods={{...periods, change}}
              onTable={onTable && (() => onTable(periods.interval))}
            />
          )}
          <PanelPayments
            title='Transactions'
            noun='transactions'
            label={`Transactions with ${withoutIbans(merchant.name)}`}
            count={merchant.count}
            main={main}
            payments={payments}
            currentId={currentTransactionId}
            linkToAll={linkTo()}
            linkTo={linkTo}
            onPress={onPressTransaction}
          />
        </div>
      )}
    </StepMovement>
  );
}

function FactValue({isIncome = false, children}: {isIncome?: boolean; children: string}) {
  return <span className={cn('tabular-nums', isIncome && 'text-positive')}>{children}</span>;
}

function MerchantTotal({
  merchant,
  read,
}: {
  merchant: MerchantGroup;
  read: MerchantPeriodsRead['read'];
}) {
  const total = merchantTotal(merchant);
  const {text, isIncome} = read ?? total;
  const {baseCurrency, paid, received} = merchant;
  const longest = longestOf(
    [
      total.text,
      `-${formatMoney(paid, baseCurrency)}`,
      `+${formatMoney(received, baseCurrency)}`,
    ].map((words) => ({text: words})),
  );
  return (
    <SteadyIdentity
      mark={<MerchantMark merchant={merchant} size='identity' />}
      title={withoutIbans(merchant.name)}
      wholeTitle
      amount={
        <Figure size='figure' longest={longest} className={isIncome ? 'text-positive' : 'text-ink'}>
          {text}
        </Figure>
      }
    >
      <HoldRoom as='text' room={[total.caption]}>
        {read ? `${read.verb} · ${read.name}` : total.caption}
      </HoldRoom>
      <HoldRoom as='text' room={[total.scope]}>
        {read ? 'All accounts and categories' : total.scope}
      </HoldRoom>
    </SteadyIdentity>
  );
}

function StatementNames({names}: {names: ReturnType<typeof statementNames>}) {
  return (
    <Fold title={`${names.length} names on your statements`}>
      <ul aria-label='Names on your statements' className='pb-2.5'>
        {names.map(({key, name, count, lastDate, amount, isIncome}) => (
          <li key={key}>
            <PropertyRow
              label={
                <>
                  <span className='text-ink'>{name}</span>
                  <span className='block text-detail'>
                    {countLabel(count, 'payment')}
                    {lastDate && ` · last ${formatBankTransactionCompactDate(lastDate)}`}
                  </span>
                </>
              }
              value={
                <span className={cn('tabular-nums', isIncome && 'text-positive')}>{amount}</span>
              }
            />
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function MerchantUnavailable({failure}: {failure: Failure}) {
  const refusal = errorCode(failure.error, ['merchant_not_found']);
  if (refusal)
    return (
      <StateBlock
        icon={<FileQuestion />}
        title={MERCHANT_ERROR_COPY[refusal].title}
        titleAs='h3'
        detail={MERCHANT_ERROR_COPY[refusal].description}
      />
    );
  return (
    <FailedLoad size='page' titleAs='h3' title="Couldn't load this merchant" failure={failure} />
  );
}

function MerchantBones(chart: ComponentProps<typeof OverTimeBones>) {
  return (
    <div role='status' aria-label='Loading merchant'>
      <div aria-hidden>
        <SteadyIdentityBones />
        <PropertyGroup>
          {Object.entries(firstFacts()).map(([label, longest]) => (
            <SteadyPropertyRow
              key={label}
              loading
              label={label}
              longest={<FactValue>{longest}</FactValue>}
            />
          ))}
        </PropertyGroup>
        <OverTimeBones {...chart} />
        <PropertyGroup title={<WordBone className='w-24' />}>
          <RowBones count={FIRST_PANEL_ROWS} />
        </PropertyGroup>
      </div>
    </div>
  );
}
