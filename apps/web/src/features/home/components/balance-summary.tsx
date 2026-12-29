import {Link} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {ChevronRight, Ellipsis} from 'lucide-react';
import {type ComponentProps, type ReactNode, useEffect} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {FittingText} from '@/components/core/fitting-text';
import {HoldRoom} from '@/components/core/hold-room';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {Mark} from '@/components/core/mark';
import {SmallCents} from '@/components/core/total';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {useBanksToCheck} from '@/features/banking/api/use-banks-to-check';
import {BankDot} from '@/features/banking/components/bank-dot';
import {BankMark} from '@/features/banking/components/bank-mark';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {
  type AccountEntry,
  type Money,
  accountBalance,
  accountsTotal,
  groupAccounts,
} from '@/features/banking/utils/account-groups';
import {balanceDays} from '@/features/banking/utils/balance-day';
import {
  currenciesWithoutRate,
  lacksRateFor,
  noRateFor,
  noTotal,
} from '@/features/banking/utils/missing-rates';
import {useBankSync} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {type OpenerLink, useOpenerLinks} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';
import {type FigureText, smallCents} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import {accountRowCount, rememberSectionCounts} from '../utils/section-counts';

type BalanceProps = {
  isAwaited?: boolean;
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  now: number;
};

const FROM_HOME = {isFromHome: true};
const USUAL_TOTAL = {amount: 10_000, currency: 'EUR'};

function totalText(balance: ReturnType<typeof useBalance>): FigureText {
  const total = balance?.total === undefined ? USUAL_TOTAL : balance.total;
  return total ? smallCents(total.amount, total.currency) : {text: '—'};
}

function BalanceTotal({balance}: {balance: ReturnType<typeof useBalance>}) {
  if (balance?.total === undefined) return <WordBone className='w-[4.5em]' />;
  return balance.total ? <SmallCents {...balance.total} /> : '—';
}

function useBalance({connections, now, isAwaited}: Omit<BalanceProps, 'failure'>) {
  const bankSync = useBankSync();
  if (!connections) return undefined;
  const {total, groups} = groupAccounts(connections, now, bankSync);
  const accounts = groups.flatMap(({name, connection, accounts}) =>
    accounts.map((entry) => ({...entry, bank: {name, connection}})),
  );
  return {
    total: total ?? (isAwaited ? undefined : null),
    withoutRate: total || isAwaited ? [] : currenciesWithoutRate(accounts),
    accounts,
    day: balanceDays(connections)?.oldest,
  };
}

export function BalanceButton({failure, ...balance}: BalanceProps) {
  return failure ? <FailedBalance failure={failure} /> : <BalanceLink {...balance} />;
}

function FailedBalance({failure}: {failure: Failure}) {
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
      <div data-opener-part='balance' className='absolute inset-0 flex items-center'>
        <FailedLoad size='header' title="Couldn't load your balance" failure={failure} />
      </div>
    </div>
  );
}

function CountAndDay({balance, now}: {balance: ReturnType<typeof useBalance>; now: number}) {
  if (!balance) return <WordBone className='w-24' />;
  const {accounts, day, withoutRate} = balance;
  if (withoutRate.length > 0)
    return (
      <>
        <span aria-hidden className='min-w-0 flex-1'>
          <FittingText texts={noRateFor(withoutRate)} />
        </span>
        <span className='sr-only'>{noTotal(lacksRateFor(withoutRate))}</span>
      </>
    );
  return (
    <>
      <span className='truncate'>
        {accounts.length === 1 ? '1 account' : `${accounts.length} accounts`}
      </span>
      {day && <span className='shrink-0 whitespace-pre'> · {shortDate(day, now)}</span>}
    </>
  );
}

function BalanceLink({now, ...read}: Omit<BalanceProps, 'failure'>) {
  const linkFrom = useOpenerLinks('balance');
  const balance = useBalance({now, ...read});
  const banksToCheck = useBanksToCheck();
  const total = totalText(balance);
  return (
    <FigureRoom longest={total} className='flex [--figure-beside:--spacing(3)]'>
      <Link
        {...linkFrom('total', {to: '/accounts', state: FROM_HOME})}
        data-opener-part='balance'
        data-testid='balance'
        className='hit-area relative flex min-h-control min-w-0 flex-col justify-center rounded-focus pr-3 font-text focus-inside hit-side'
      >
        {banksToCheck && <BankDot className='absolute top-1.5 right-0' />}
        <small className='flex text-detail text-ink-quiet'>
          <CountAndDay balance={balance} now={now} />
        </small>
        <strong data-sweeps={read.isAwaited || undefined} className='flex text-ink'>
          <Figure size='portfolio' longest={total}>
            <BalanceTotal balance={balance} />
          </Figure>
          {banksToCheck && <span className='sr-only'>, {banksToCheck}</span>}
        </strong>
      </Link>
    </FigureRoom>
  );
}

type AccountsRoom = {total: number; hasDay: boolean; count: number; height: number};

export function BalanceColumn({
  connections,
  failure,
  now,
  isAwaited,
  accounts,
}: BalanceProps & {accounts: AccountsRoom}) {
  const balance = useBalance({connections, now, isAwaited});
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

const ACCOUNT_LINE =
  '@container flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-3 py-1.5 text-control text-ink';

const balanceText = (money: Money | null) =>
  money ? formatMoney(money.amount, money.currency) : '—';

const restTotal = (rest: AccountEntry[]) =>
  rest.every(({account}) => accountBalance(account)) ? accountsTotal(rest) : null;

function AccountWords({mark, name, amount}: {mark: ReactNode; name: ReactNode; amount: ReactNode}) {
  return (
    <>
      <span className='flex min-w-0 flex-[1_1_7.5rem] items-center gap-2.5'>
        {mark}
        <span className='min-w-0 wrap-anywhere'>{name}</span>
      </span>
      {amount}
    </>
  );
}

const AccountAmount = ({text, children = text}: {text: string; children?: ReactNode}) => (
  <Figure size='control' longest={{text}} className='ml-auto'>
    {children}
  </Figure>
);

function AccountRow({link, ...words}: {link: OpenerLink} & ComponentProps<typeof AccountWords>) {
  return (
    <li className='flex min-h-row border-b border-rule'>
      <Link
        {...link}
        className={cn(
          ACCOUNT_LINE,
          'hit-area rounded-focus focus-inside hit-side hover:text-action',
        )}
      >
        <AccountWords {...words} />
      </Link>
    </li>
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
  const rows = balance && accountRowCount(balance.accounts.length);
  const shown = balance?.accounts.slice(0, rows?.shown) ?? [];
  const rest = balance?.accounts.slice(shown.length) ?? [];
  const artwork = useBankArtwork(shown.map(({bank}) => bank.name));
  const figure = useRememberedRoom<HTMLDivElement>('balanceRoom', balance !== undefined);
  const list = useRememberedRoom<HTMLUListElement>('accountsRoom', balance !== undefined);
  const count = balance?.accounts.length;
  const hasDay = balance ? balance.day !== undefined : accounts.hasDay;
  useEffect(() => {
    if (count !== undefined) rememberSectionCounts({accounts: count, balanceDay: Number(hasDay)});
  }, [count, hasDay]);
  return (
    <>
      <div className='flex items-start gap-3'>
        <Link
          {...linkFrom('total', {to: '/accounts', state: FROM_HOME})}
          className='group @container hit-area block min-w-0 flex-1 rounded-focus focus-inside hit-side'
        >
          <h2 className='flex min-h-control items-center gap-1 font-text text-context text-ink-soft group-hover:text-action'>
            Total balance
            <ChevronRight aria-hidden className='size-4 icon-stroke' />
          </h2>
          <div
            ref={figure}
            style={!balance && accounts.total ? {height: accounts.total} : undefined}
          >
            <p className='flex text-ink'>
              <Figure size='side-total' longest={totalText(balance)}>
                <BalanceTotal balance={balance} />
              </Figure>
            </p>
            {balance && balance.withoutRate.length > 0 && (
              <p className='text-detail text-balance text-ink-quiet'>
                {noTotal(lacksRateFor(balance.withoutRate))}
              </p>
            )}
          </div>
        </Link>
        <AddDataButton />
      </div>
      {hasDay && (
        <p className='mt-1 flex text-detail text-ink-quiet'>
          {balance?.day ? `Updated ${shortDate(balance.day, now)}` : <WordBone className='w-24' />}
        </p>
      )}
      {!balance && (
        <div
          style={accounts.height ? {height: accounts.height} : undefined}
          className='mt-4 flex flex-col overflow-hidden border-t border-rule'
        >
          {Array.from({length: accountRowCount(accounts.count).all}, (_, index) => (
            <div key={index} className='flex min-h-row grow border-b border-rule'>
              <div className={ACCOUNT_LINE}>
                <AccountWords
                  mark={<LineBone className='size-bank-mark' />}
                  name={<WordBone words='Example current account' />}
                  amount={
                    <AccountAmount text='€1,000.00'>
                      <WordBone words='€1,000.00' />
                    </AccountAmount>
                  }
                />
              </div>
            </div>
          ))}
        </div>
      )}
      {balance && (
        <ul ref={list} className='mt-4 border-t border-rule'>
          {shown.map(({account, bank}) => (
            <AccountRow
              key={account.id}
              link={linkFrom(account.id, {
                to: '/accounts',
                search: {accountId: account.id},
                state: FROM_HOME,
              })}
              mark={<BankMark name={bank.name} artwork={artwork(bank.name, bank.connection)} />}
              name={names.get(account.id)}
              amount={<AccountAmount text={balanceText(accountBalance(account))} />}
            />
          ))}
          {rest.length > 0 && (
            <AccountRow
              link={linkFrom('more', {to: '/accounts', state: FROM_HOME})}
              mark={<Mark size='bank' icon={<Ellipsis />} />}
              name={`${rest.length} more`}
              amount={
                <AccountAmount text={balanceText(restTotal(rest))}>
                  {balance.total === undefined && !restTotal(rest) ? (
                    <WordBone words='€1,000.00' />
                  ) : undefined}
                </AccountAmount>
              }
            />
          )}
        </ul>
      )}
    </>
  );
}
