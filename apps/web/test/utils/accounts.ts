import type {Page} from '@playwright/test';
import type {BankBalanceTrend, BankConnection, ScopedBankBalanceTrend} from '@wisp/contracts';
import {differenceInMonths, parseISO} from 'date-fns';

import {API_URL} from '../fixtures';
import {fulfillJson, worstCaseReply} from './api-mocks';

function balanceTrend(
  accounts: {id: string; start: number; step: number; rate?: number}[],
  months = 12,
): BankBalanceTrend {
  const today = new Date();
  const periods = Array.from({length: months}, (_, index) => {
    const end = new Date(today.getFullYear(), today.getMonth() - months + 2 + index, 0);
    const last = index === months - 1;
    const day = last ? today : end;
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return {
      start: `${date.slice(0, 7)}-01`,
      end: date,
      complete: !last,
      total: null,
      unknownBalances: 0,
      accounts: accounts.map(({id, start, step, rate = 1}) => ({
        id,
        balance: ((start + step * index) * rate).toFixed(2),
        ownBalance: (start + step * index).toFixed(2),
        unknown: false,
      })),
    };
  });
  return {baseCurrency: 'EUR', interval: 'month', periods};
}

export const loseDollarRate = (
  page: Page,
  lost: 'lately' | 'aYearAgo' | 'atMonthEnds' | 'always' = 'lately',
) =>
  worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
    const response = await route.fetch();
    const trend = (await response.json()) as ScopedBankBalanceTrend;
    const read = await page.request.get(`${API_URL}/bank-connections`);
    const counted = ((await read.json()) as BankConnection[]).flatMap((one) => one.bankAccounts);
    const {searchParams} = new URL(route.request().url());
    const from = searchParams.get('from')!;
    const atMonthEnds = searchParams.get('interval') === 'day' ? 10 : 0;
    const months =
      lost === 'aYearAgo' && differenceInMonths(new Date(), parseISO(from)) > 12 ? 24 : 12;
    const known = {lately: 10, aYearAgo: months - 12, atMonthEnds, always: 0}[lost];
    const line = balanceTrend(
      counted.map(({id}) => ({id, start: 10, step: 0})),
      months,
    );
    const periods = line.periods.map((period, index) => {
      if (index < known) return {...period, total: '30.00'};
      const accounts = period.accounts.map((account, at) =>
        counted[at].currency === 'USD' ? {...account, balance: null} : account,
      );
      return {...period, accounts};
    });
    const knownDays = {from: periods[0].start, to: periods[periods.length - 1].end};
    await fulfillJson<ScopedBankBalanceTrend>(route, {...trend, periods, knownDays}, response);
  });
