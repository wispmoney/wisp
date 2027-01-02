import type {Page} from '@playwright/test';

export function home(page: Page) {
  const main = page.getByRole('main');
  const title = main.getByRole('heading', {level: 1, name: 'Home', exact: true});
  const section = (name: string | RegExp) => main.getByRole('region', {name, exact: true});
  const spending = section('Spending');
  const chart = spending.getByRole('slider', {name: 'Spending up to and including the day'});
  const line = (text: RegExp) => spending.getByRole('paragraph').filter({hasText: text});
  const showAll = page.getByRole('button', {name: /^Remove account, /});
  const reset = spending.getByRole('button', {name: 'Reset'});
  const phoneBalance = page
    .getByTestId('page-title-row')
    .getByRole('link', {name: /^(\d+ accounts?\b|Total balance\b|No total, )/});
  return {
    title,
    section,
    spending,
    latest: section(/^(Latest transactions|Up to .+)$/),
    figure: spending.getByRole('link', {name: /^Spending up to and including /}),
    delta: line(/\busual\b|^No data for | no data for /),
    periodButton: spending.getByRole('button', {name: /^Period, /}),
    previousPeriod: spending.getByRole('button', {name: /^Previous /}),
    nextPeriod: spending.getByRole('button', {name: /^Next /}),
    countedDays: section('By category')
      .getByText(/^\d+( \w+)?( – \d+ \w+)?$/)
      .first(),
    reset,
    pickedReading: reset.locator('xpath=..'),
    chart,
    spendingLines: chart.locator('g > path[stroke]'),
    usualLine: chart.getByTestId('usual-line'),
    usualByTheEnd: chart.locator('[data-chart-compared-end]'),
    missingDays: chart.locator('svg > rect'),
    dayPin: chart.locator('[data-chart-pin]'),
    flow: (name: 'Income' | 'Left over') => spending.getByRole('link', {name}),
    onlyDay: spending.getByRole('link', {name: /^On \d+ \w+: /}),
    dayByDay: spending.getByRole('button', {name: 'Day by day'}),
    dayTable: page.getByRole('table', {name: /^Spending by day/}),
    heldBack: line(/ has no data after .+Leave (out |it out)/),
    outOfDate: line(/ has no data after \d+\s\w+$/),
    noRecentData: spending.getByRole('button', {name: /^\d+ accounts have no recent data$/}),
    scopeBand: spending.getByRole('group', {name: 'Filters in force'}),
    chosenAccounts: spending.getByRole('button', {name: /, edit account$/}),
    showAll,
    balance: section('Total balance').or(phoneBalance).filter({visible: true}),
    phoneBalance,
    emptyStateTitle: main.getByRole('heading', {name: 'No data yet'}),
    outline: main.locator('[data-outline]').first(),
    // WebKit: aborts Home's code import when the page is left before it loads, and the router's reload of Home then
    // cancels the next `page.goto`.
    async arrived() {
      await page.waitForURL('/');
      await title.waitFor({state: 'attached'});
    },
  };
}

export async function onlyMainAccount(page: Page) {
  const account = home(page).balance.getByRole('listitem').getByRole('link');
  const link = new URL((await account.getAttribute('href'))!, page.url());
  return `/?accounts=${encodeURIComponent(JSON.stringify([link.searchParams.get('accountId')]))}`;
}
