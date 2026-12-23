import {Link} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {SmallCents} from '@/components/core/total';
import {AddDataButton} from '@/components/shell/app-nav';
import {BankDot} from '@/components/shell/nav-item';
import {useAccountsBadge} from '@/components/shell/use-nav-badges';
import {shortDate} from '@/features/accounts/utils/account-freshness';
import {accountBalance, groupAccounts} from '@/features/accounts/utils/account-groups';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {formatMoney} from '@/features/dashboard/utils/money';
import {useBankSync} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

import {balanceDays} from '../utils/balance-day';
import {type Failure, LoadFailed} from './load-failed';

type BalanceProps = {
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  now: number;
};

const LONG_TOTAL = 11;

function BalanceTotal({balance}: {balance: ReturnType<typeof useBalance>}) {
  if (!balance) return ' ';
  return balance.total ? <SmallCents {...balance.total} /> : '—';
}

function useBalance(connections: BankConnection[] | undefined, now: number) {
  const bankSync = useBankSync();
  if (!connections) return undefined;
  const {total, groups} = groupAccounts(connections, now, bankSync);
  const accounts = groups.flatMap((group) => group.accounts);
  return {total, accounts, day: balanceDays(connections)?.oldest};
}

export function BalanceButton({connections, now}: Omit<BalanceProps, 'failure'>) {
  const balance = useBalance(connections, now);
  const badge = useAccountsBadge();
  const total = balance?.total ? formatMoney(balance.total.amount, balance.total.currency) : '';
  const count = balance?.accounts.length ?? 0;
  const detail = balance && [
    count === 1 ? '1 account' : `${count} accounts`,
    balance.day && shortDate(balance.day, now),
  ];
  return (
    <div className='@container flex min-w-0 flex-1'>
      <Link
        to='/accounts'
        data-testid='balance'
        className='hit-area relative flex min-h-control min-w-0 flex-col justify-center rounded-focus pr-3 font-text'
      >
        {badge && <BankDot className='absolute top-1.5 right-0' />}
        <small className='truncate text-detail text-ink-quiet'>
          {detail ? detail.filter(Boolean).join(' · ') : ' '}
        </small>
        <strong
          className={cn(
            'text-portfolio whitespace-nowrap text-ink tabular-nums',
            total.length > LONG_TOTAL
              ? '[--text-portfolio:var(--text-portfolio-long-fit)]'
              : '[--text-portfolio:var(--text-portfolio-fit)]',
          )}
        >
          <BalanceTotal balance={balance} />
          {badge && <span className='sr-only'>, {badge.label}</span>}
        </strong>
      </Link>
    </div>
  );
}

export function BalanceColumn({connections, failure, now}: BalanceProps) {
  const balance = useBalance(connections, now);
  return (
    <section aria-label='Total balance' data-testid='balance' className='font-text'>
      {!balance && failure ? (
        <div className='flex items-start gap-3'>
          <LoadFailed title="Couldn't load your balance" failure={failure} className='flex-1' />
          <AddDataButton />
        </div>
      ) : (
        <BalanceDetail balance={balance} now={now} />
      )}
    </section>
  );
}

function BalanceDetail({balance, now}: {balance: ReturnType<typeof useBalance>; now: number}) {
  const names = useAccountNames();
  return (
    <>
      <div className='flex items-start gap-3'>
        <Link
          to='/accounts'
          className='group @container hit-area block min-w-0 flex-1 rounded-focus'
        >
          <h2 className='flex min-h-control items-center gap-1 font-text text-context text-ink-soft group-hover:text-action'>
            Total balance
            <ChevronRight aria-hidden className='size-4 icon-stroke' />
          </h2>
          <p className='font-display text-side-total text-[length:var(--text-side-total-fit)] wrap-anywhere text-ink tabular-nums'>
            <BalanceTotal balance={balance} />
          </p>
        </Link>
        <AddDataButton />
      </div>
      {balance?.day && (
        <p className='mt-1 text-detail text-ink-quiet'>Updated {shortDate(balance.day, now)}</p>
      )}
      <ul className='mt-4 border-t border-rule'>
        {balance?.accounts.map(({account}) => {
          const money = accountBalance(account);
          return (
            <li key={account.id}>
              <Link
                to='/accounts'
                search={{accountId: account.id}}
                className='flex min-h-row items-center gap-3 border-b border-rule py-1.5 text-control text-ink hover:text-action'
              >
                <span className='min-w-0 flex-1 wrap-anywhere'>{names.get(account.id)}</span>
                <span className='tabular-nums'>
                  {money ? formatMoney(money.amount, money.currency) : '—'}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
