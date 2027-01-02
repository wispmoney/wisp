import type {DataCoverage} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {dashboardQueryKeys} from '../../src/features/banking/api/aggregate-query-keys';
import {shownPeriod} from '../../src/features/banking/utils/shown-period';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {createHookHarness} from '../utils/hook-harness';

const CALENDAR = {today: '2026-12-20', startDay: 1};
const ACCOUNTS = MOCK_CONNECTION.bankAccounts.map(({id}) => id);
const COVERAGE: DataCoverage = {
  from: '2026-11-21',
  to: CALENDAR.today,
  lastCoveredDay: '2026-12-10',
  accounts: ACCOUNTS.map((bankAccountId) => ({
    bankAccountId,
    source: 'sync',
    coveredFrom: '2026-02-05',
    coveredThrough: '2026-12-10',
    ranges: [],
    balance: null,
  })),
};

test('dates too long for a report are not judged by the report of another period', () => {
  const {client, renderHook} = createHookHarness({
    '@/features/banking/hooks/use-calendar': {useCalendar: () => CALENDAR},
    '@/features/banking/api/use-held-bank-connections': {
      useHeldBankConnections: () => ({bankConnections: [MOCK_CONNECTION], isPending: false}),
    },
    '@/utils/api': {api: {get: () => new Promise(() => undefined)}},
  });
  client.setQueryData(dashboardQueryKeys.coverage(CALENDAR.today), COVERAGE);
  const keepReport = (period: Parameters<typeof shownPeriod>[0]) =>
    client.setQueryData(
      dashboardQueryKeys.spendingPace(CALENDAR.today, {
        accounts: ACCOUNTS,
        period: shownPeriod(period, CALENDAR).query,
      }),
      {lastCoveredDay: '2026-12-10', spending: null},
    );
  const emptyIn = (from: string, to: string) =>
    renderHook<{empty: {title: string} | null}>(
      'src/features/transactions/hooks/use-dates-without-data.ts',
      'useDatesWithoutData',
      {dates: {from, to}, accounts: ACCOUNTS, isAsked: true},
    ).empty;

  keepReport({interval: 'custom', period: '2026-08-01', to: '2026-08-31'});
  expect(emptyIn('2026-08-01', '2026-08-31')).toMatchObject({title: 'These days are missing'});

  keepReport({});
  expect(emptyIn('2010-01-01', '2026-12-09')).toBeNull();
});
