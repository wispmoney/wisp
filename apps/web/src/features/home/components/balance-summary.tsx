import {Link} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {SmallCents} from '@/components/core/total';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {useBanksToCheck} from '@/features/banking/api/use-banks-to-check';
import {BankDot} from '@/features/banking/components/bank-dot';
import {BankMark} from '@/features/banking/components/bank-mark';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {accountBalance, groupAccounts} from '@/features/banking/utils/account-groups';
import {balanceDays} from '@/features/banking/utils/balance-day';
import {useBankSync} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';
import {type FigureText, smallCents} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';

type BalanceProps = {
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  now: number;
};

const totalText = (balance: ReturnType<typeof useBalance>): FigureText =>
  balance?.total ? smallCents(balance.total.amount, balance.total.currency) : {text: '—'};

function BalanceTotal({balance}: {balance: ReturnType<typeof useBalance>}) {
  if (!balance) return '\u00a0';
  return balance.total ? <SmallCents {...balance.total} /> : '—';
}

function useBalance(connections: BankConnection[] | undefined, now: number) {
  const bankSync = useBankSync();
  if (!connections) return undefined;
  const {total, groups} = groupAccounts(connections, now, bankSync);
  const accounts = groups.flatMap(({name, connection, accounts}) =>
    accounts.map(({account}) => ({account, bank: {name, connection}})),
  );
  return {total, accounts, day: balanceDays(connections)?.oldest};
}

export function BalanceButton({connections, now}: Omit<BalanceProps, 'failure'>) {
  const linkFrom = useOpenerLinks('balance');
  const balance = useBalance(connections, now);
  const banksToCheck = useBanksToCheck();
  const total = totalText(balance);
  const count = balance?.accounts.length ?? 0;
  return (
    <FigureRoom longest={total} className='flex [--figure-beside:--spacing(3)]'>
      <Link
        {...linkFrom('total', {to: '/accounts'})}
        data-opener-part='balance'
        data-testid='balance'
        className='hit-area relative flex min-h-control min-w-0 flex-col justify-center rounded-focus pr-3 font-text focus-inside hit-side'
      >
        {banksToCheck && <BankDot className='absolute top-1.5 right-0' />}
        <small className='flex text-detail text-ink-quiet'>
          {balance ? (
            <>
              <span className='truncate'>{count === 1 ? '1 account' : `${count} accounts`}</span>
              {balance.day && (
                <span className='shrink-0 whitespace-pre'> · {shortDate(balance.day, now)}</span>
              )}
            </>
          ) : (
            '\u00a0'
          )}
        </small>
        <strong className='flex text-ink'>
          <Figure size='portfolio' longest={total}>
            <BalanceTotal balance={balance} />
          </Figure>
          {banksToCheck && <span className='sr-only'>, {banksToCheck}</span>}
        </strong>
      </Link>
    </FigureRoom>
  );
}

export function BalanceColumn({connections, failure, now}: BalanceProps) {
  const balance = useBalance(connections, now);
  return (
    <section
      aria-label='Total balance'
      data-opener-part='balance'
      data-testid='balance'
      className='font-text'
    >
      {!balance && failure ? (
        <div className='flex items-start gap-3'>
          <FailedLoad title="Couldn't load your balance" failure={failure} className='flex-1' />
          <AddDataButton />
        </div>
      ) : (
        <BalanceDetail balance={balance} now={now} />
      )}
    </section>
  );
}

function BalanceDetail({balance, now}: {balance: ReturnType<typeof useBalance>; now: number}) {
  const linkFrom = useOpenerLinks('balance');
  const names = useAccountNames();
  const artwork = useBankArtwork(balance?.accounts.map(({bank}) => bank.name) ?? []);
  return (
    <>
      <div className='flex items-start gap-3'>
        <Link
          {...linkFrom('total', {to: '/accounts'})}
          className='group @container hit-area block min-w-0 flex-1 rounded-focus focus-inside hit-side'
        >
          <h2 className='flex min-h-control items-center gap-1 font-text text-context text-ink-soft group-hover:text-action'>
            Total balance
            <ChevronRight aria-hidden className='size-4 icon-stroke' />
          </h2>
          <p className='flex text-ink'>
            <Figure size='side-total' longest={totalText(balance)}>
              <BalanceTotal balance={balance} />
            </Figure>
          </p>
        </Link>
        <AddDataButton />
      </div>
      {balance?.day && (
        <p className='mt-1 text-detail text-ink-quiet'>Updated {shortDate(balance.day, now)}</p>
      )}
      <ul className='mt-4 border-t border-rule'>
        {balance?.accounts.map(({account, bank}) => {
          const money = accountBalance(account);
          const amount = money ? formatMoney(money.amount, money.currency) : '—';
          return (
            <li key={account.id} className='flex min-h-row border-b border-rule'>
              <Link
                {...linkFrom(account.id, {to: '/accounts', search: {accountId: account.id}})}
                className='@container hit-area flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-3 rounded-focus py-1.5 text-control text-ink focus-inside hit-side hover:text-action'
              >
                <span className='flex min-w-0 flex-[1_1_7.5rem] items-center gap-2.5'>
                  <BankMark round name={bank.name} artwork={artwork(bank.name, bank.connection)} />
                  <span className='min-w-0 wrap-anywhere'>{names.get(account.id)}</span>
                </span>
                <Figure size='control' longest={{text: amount}} className='ml-auto'>
                  {amount}
                </Figure>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
