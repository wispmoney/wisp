import type {BankTransaction} from '@wisp/contracts';
import type {MouseEvent} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {PropertyGroup} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import type {NearbyScope} from '@/features/banking/api/use-get-nearby-transactions';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction} from '@/features/banking/components/transaction-drawing';
import {
  formatBankTransactionCompactDate,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {toCents} from '@/utils/cents';
import {countLabel} from '@/utils/count-label';
import {dotted} from '@/utils/dotted';
import {unlessHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {PaymentsRead} from '../../hooks/use-payments-around';

type Noun = 'payment' | 'transaction';

const nounOf = ({direction}: BankTransaction): Noun =>
  direction === 'INCOME' ? 'transaction' : 'payment';
const titleOf = (noun: Noun) =>
  noun === 'payment' ? 'Payments around this one' : 'Transactions around this one';
const SHOWN = 3;
const ROOM = [<RowBones key='rows' count={SHOWN} still />];

type PaymentsAroundProps = {
  transaction: BankTransaction;
  read: PaymentsRead;
  onOpen: (id: string) => void;
};

export function PaymentsAround({transaction, read, onOpen}: PaymentsAroundProps) {
  const {scope, isScopeAwaited} = read;
  if (isScopeAwaited)
    return (
      <div role='status' aria-label={`Loading ${nounOf(transaction)}s`}>
        <PaymentsAroundBones isRecurring noun={nounOf(transaction)} />
      </div>
    );
  if (!scope) return null;
  return <Nearby scope={scope} transaction={transaction} read={read} onOpen={onOpen} />;
}

const USUAL_COUNT = 100;

function AllLink({noun, link}: {noun: Noun; link?: {scope: NearbyScope; total: number} | false}) {
  return (
    <HoldRoom
      align='end'
      room={[
        <TextLink key='usual' to='/transactions'>
          All {countLabel(USUAL_COUNT, noun)}
        </TextLink>,
      ]}
    >
      {link && (
        <TextLink to='/transactions' search={link.scope}>
          All {countLabel(link.total, noun)}
        </TextLink>
      )}
    </HoldRoom>
  );
}

export const PaymentsAroundBones = ({
  isRecurring,
  noun = 'payment',
}: {
  isRecurring: boolean;
  noun?: Noun;
}) => (
  <PropertyGroup
    title={titleOf(noun)}
    action={<AllLink noun={isRecurring ? noun : 'transaction'} />}
  >
    <RowBones count={SHOWN} />
  </PropertyGroup>
);

const PaymentBones = ({noun}: {noun: Noun}) => (
  <div role='status' aria-label={`Loading ${noun}s`}>
    <RowBones count={SHOWN} />
  </div>
);

function Nearby({
  scope,
  transaction,
  read: {nearby, failure, ofMerchant, total, isCounting},
  onOpen,
}: PaymentsAroundProps & {scope: NearbyScope}) {
  const noun = nounOf(transaction);
  const title = titleOf(noun);
  const {items, longest} = useListedAmounts(nearby?.shown ?? [], useKnownCurrency());
  const noteOf = (payment: BankTransaction, index: number) => {
    const before = nearby?.shown[index + 1] ?? nearby?.below;
    return dotted([
      payment.id === transaction.id && 'This one',
      !ofMerchant && !nearby?.hasGap && before && changeFrom(payment, before),
    ]);
  };
  const press = (id: string, event: MouseEvent) => {
    if (opensNewTab(event)) return;
    event.preventDefault();
    if (id !== transaction.id) onOpen(id);
  };
  const content = () => {
    if (failure)
      return (
        <FailedLoad
          titleAs='h3'
          title={`Couldn't load the ${noun}s around this one`}
          failure={failure}
        />
      );
    if (!nearby || isCounting) return <PaymentBones noun={noun} />;
    if (total === 1)
      return (
        <p className='py-3 text-detail text-pretty wrap-anywhere text-ink-quiet'>
          First {noun} {noun === 'transaction' ? 'from' : 'to'}{' '}
          {resolveBankTransactionDisplayTitle(transaction)}. Later ones will show up here.
        </p>
      );
    return (
      <FigureRoom as='column' longest={longest}>
        <ul aria-label={title} className='flex flex-col'>
          {items.map(({transaction: payment, second}, index) => (
            <li key={payment.id} className='@container/rows min-h-row'>
              <RowLink
                look='list'
                to='/transactions'
                search={{...scope, transactionId: payment.id}}
                selected={payment.id === transaction.id}
                onClick={(event) => press(payment.id, event)}
                leading={<PaymentMark transaction={payment} />}
                {...drawTransaction({
                  transaction: payment,
                  name: formatBankTransactionCompactDate(payment.date),
                  account: null,
                  isAccountAwaited: false,
                  withoutCategory: true,
                  withoutRecurring: true,
                  second,
                  dateInDetail: noteOf(payment, index),
                })}
              />
            </li>
          ))}
        </ul>
      </FigureRoom>
    );
  };
  return (
    <PropertyGroup
      title={title}
      action={
        <AllLink
          noun={ofMerchant ? 'transaction' : noun}
          link={!!nearby && !!total && total > nearby.shown.length && {scope, total}}
        />
      }
    >
      <HoldRoom room={ROOM}>{content()}</HoldRoom>
    </PropertyGroup>
  );
}

type Paid = Pick<BankTransaction, 'amount' | 'currency'>;

function changeFrom(payment: Paid, before: Paid) {
  if (before.currency !== payment.currency) return null;
  const cents = Math.abs(toCents(payment.amount)) - Math.abs(toCents(before.amount));
  if (cents === 0) return null;
  return unlessHidden(
    `${centsMoney(Math.abs(cents), payment.currency)} ${cents > 0 ? 'more' : 'less'} than before`,
    cents > 0 ? 'More than before' : 'Less than before',
  );
}
