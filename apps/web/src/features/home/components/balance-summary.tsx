import {Link} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {SmallCents} from '@/components/core/total';
import {useRetry} from '@/components/core/use-retry';
import {describeFailure} from '@/components/shared/load-failure';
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

import {useRememberedRoom} from '../hooks/use-remembered-room';
import {rememberSectionCounts} from '../utils/section-counts';

type BalanceProps = {
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  now: number;
};

const totalText = (balance: ReturnType<typeof useBalance>): FigureText =>
  balance?.total ? smallCents(balance.total.amount, balance.total.currency) : {text: '—'};

function BalanceTotal({balance}: {balance: ReturnType<typeof useBalance>}) {
  if (!balance) return <WordBone className='w-[4.5em]' />;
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

export function BalanceButton({connections, failure, now}: BalanceProps) {
  return failure ? (
    <FailedBalance failure={failure} />
  ) : (
    <BalanceLink connections={connections} now={now} />
  );
}

function FailedBalance({failure}: {failure: Failure}) {
  const root = useRef<HTMLDivElement>(null);
  const {retrying, tries, retry} = useRetry(root, failure.retry);
  const {offline} = describeFailure(failure.error);
  return (
    <div className='relative min-w-0 flex-1 font-text'>
      <span aria-hidden className='invisible flex min-h-control flex-col justify-center'>
        <small className='text-detail'>{'\u00a0'}</small>
        <strong className='flex'>
          <Figure size='portfolio' longest={{text: '0'}}>
            {'\u00a0'}
          </Figure>
        </strong>
      </span>
      <div
        ref={root}
        data-opener-part='balance'
        className='absolute inset-0 flex flex-col items-start justify-center'
      >
        <small key={tries} role='alert' className='block max-w-full truncate text-detail text-ink'>
          {offline ? "You're offline" : "Couldn't load your balance"}
        </small>
        <Button
          variant='text'
          height='line'
          data-retry
          busy={retrying}
          busyLabel='Trying again…'
          waitsAt='start'
          onClick={retry}
        >
          Try again
        </Button>
      </div>
    </div>
  );
}

function BalanceLink({connections, now}: Omit<BalanceProps, 'failure'>) {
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
            <WordBone className='w-24' />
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

type AccountsRoom = {total: number; count: number; height: number};

export function BalanceColumn({
  connections,
  failure,
  now,
  accounts,
}: BalanceProps & {accounts: AccountsRoom}) {
  const balance = useBalance(connections, now);
  return (
    <section
      aria-label='Total balance'
      data-opener-part='balance'
      data-testid='balance'
      className='font-text'
    >
      {!balance && failure ? (
        <HoldRoom
          room={[<BalanceDetail key='detail' balance={undefined} now={now} accounts={accounts} />]}
        >
          <div className='flex items-start gap-3'>
            <FailedLoad title="Couldn't load your balance" failure={failure} className='flex-1' />
            <AddDataButton />
          </div>
        </HoldRoom>
      ) : (
        <BalanceDetail balance={balance} now={now} accounts={accounts} />
      )}
    </section>
  );
}

function BalanceDetail({
  balance,
  now,
  accounts,
}: {
  balance: ReturnType<typeof useBalance>;
  now: number;
  accounts: AccountsRoom;
}) {
  const linkFrom = useOpenerLinks('balance');
  const names = useAccountNames();
  const artwork = useBankArtwork(balance?.accounts.map(({bank}) => bank.name) ?? []);
  const figure = useRememberedRoom<HTMLParagraphElement>('balanceRoom', balance !== undefined);
  const list = useRememberedRoom<HTMLUListElement>('accountsRoom', balance !== undefined);
  const count = balance?.accounts.length;
  useEffect(() => {
    if (count !== undefined) rememberSectionCounts({accounts: count});
  }, [count]);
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
          <p
            ref={figure}
            style={!balance && accounts.total ? {height: accounts.total} : undefined}
            className='flex text-ink'
          >
            <Figure size='side-total' longest={totalText(balance)}>
              <BalanceTotal balance={balance} />
            </Figure>
          </p>
        </Link>
        <AddDataButton />
      </div>
      {(!balance || balance.day) && (
        <p className='mt-1 flex text-detail text-ink-quiet'>
          {balance?.day ? `Updated ${shortDate(balance.day, now)}` : <WordBone className='w-24' />}
        </p>
      )}
      {!balance && (
        <div
          style={accounts.height ? {height: accounts.height} : undefined}
          className='mt-4 overflow-hidden border-t border-rule'
        >
          {Array.from({length: accounts.count}, (_, index) => (
            <div
              key={index}
              className='flex min-h-row items-center gap-2.5 border-b border-rule py-1.5 text-control'
            >
              <LineBone className='size-bank-mark' />
              <WordBone className='w-32' />
              <WordBone className='ml-auto w-16' />
            </div>
          ))}
        </div>
      )}
      {balance && (
        <ul ref={list} className='mt-4 border-t border-rule'>
          {balance.accounts.map(({account, bank}) => {
            const money = accountBalance(account);
            const amount = money ? formatMoney(money.amount, money.currency) : '—';
            return (
              <li key={account.id} className='flex min-h-row border-b border-rule'>
                <Link
                  {...linkFrom(account.id, {to: '/accounts', search: {accountId: account.id}})}
                  className='@container hit-area flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-3 rounded-focus py-1.5 text-control text-ink focus-inside hit-side hover:text-action'
                >
                  <span className='flex min-w-0 flex-[1_1_7.5rem] items-center gap-2.5'>
                    <BankMark
                      round
                      name={bank.name}
                      artwork={artwork(bank.name, bank.connection)}
                    />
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
      )}
    </>
  );
}
