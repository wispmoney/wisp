import type {Page, Request} from '@playwright/test';

import {HOME_NOW, lateSavingsHome, paid, standingOutHome} from '../../data/home-bank-data.data';
import {asksForAllAccounts} from '../../data/report-scope.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  home,
  onlyMainAccount,
  sidebar,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, staggerHome} from '../../utils/api-mocks';
import {watchConnections} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {expectLoaded, layoutShifts, setTextSize} from '../../utils/layout';
import {movedPlaces, placedOn, recordPlaces} from '../../utils/placed';
import {READ_TRIES, recordQueries} from '../../utils/requests';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

test.beforeEach(async ({page, bankData}) => {
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
});

const LATE_BANKS = [
  'Example savings for the new kitchen',
  'Example card for travelling abroad',
].map((alias, index) => {
  const [, savings] = lateSavingsHome();
  const account = {...savings.accounts[0], alias, transactions: []};
  return {
    ...savings,
    accounts: [{...account, transactionsFetchedThrough: `2026-10-${20 + index * 5}`}],
  };
});

const PACE = '**/bank-transactions/spending-pace?**';
const NOTES_STAGGER: Record<string, number> = {
  '**/bank-connections': 100,
  [PACE]: 600,
  '**/bank-connections/coverage?**': 450,
  '**/recurring-series?**': 200,
  '**/bank-transactions/review-counts': 300,
  '**/bank-transactions/stands-out?**': 400,
  '**/bank-transactions?**': 500,
};
const COVERAGE_LAST = {[PACE]: 300, '**/bank-connections/coverage?**': 1000};

async function visitWithNotes(page: Page, {text = '100%', url = '/'} = {}) {
  await setTextSize(page, text);
  await page.clock.install({time: HOME_NOW});
  await page.goto(url);
  await expect(home(page).figure).toBeVisible();
  await expectLoaded(page.getByRole('main'));
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
    .toContain('"coverage"');
}

const LATER_THAT_DAY = new Date('2026-11-05T15:00:00.000Z');
const NEXT_MORNING = new Date('2026-11-06T08:00:00.000Z');

async function openRecorded(
  page: Page,
  {at = HOME_NOW, answers = {}, url = '/'}: {at?: Date; answers?: object; url?: string} = {},
) {
  await page.clock.setSystemTime(at);
  await recordPlaces(page);
  (await staggerHome(page, Object.entries({...NOTES_STAGGER, ...answers}))).release();
  const dates = page.waitForResponse('**/bank-connections/coverage?**');
  await page.goto(url);
  await expect(home(page).figure).toBeVisible();
  await expect(home(page).latest).toContainText('Example Gym');
  await expectLoaded(page.getByRole('main'));
  await (await dates).finished();
}

const SINCE_AUGUST = {
  syncedAt: '2026-11-05T11:00:00.000Z',
  accounts: [
    {
      transactionsFetchedThrough: '2026-11-05',
      alias: 'Example account for the summer house',
      balance: '300.00',
      transactions: [paid('2026-08-14', '-12.00', 'Example Kiosk', 'EATING_OUT')],
    },
  ],
};

for (const width of [390, 1440])
  for (const text of ['100%', '150%'])
    test(`at ${width}px and ${text} text, with two accounts behind, nothing on Home moves the next morning`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(20_000);
      for (const bank of LATE_BANKS) await bankData(bank);
      await page.setViewportSize({width, height: 900});
      await visitWithNotes(page, {text});
      await openRecorded(page, {at: NEXT_MORNING});
      await expect(home(page).heldBack).toBeVisible();
      expect(await movedPlaces(page)).toEqual([]);
      const placed = await placedOn(page);
      const heading = placed.find(
        ({what}) => what === 'Latest transactions: h2 Latest transactions',
      )!;
      const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
      expect(heading.frame, 'the sections stand there before the figures').toBeLessThan(
        figure.frame,
      );
    });

for (const {who, banks, note, answers} of [
  {who: 'two accounts behind', banks: LATE_BANKS, note: 'Leave it out', answers: {}},
  {
    who: 'an account that counts from August',
    banks: [SINCE_AUGUST],
    note: 'counts from 14 Aug',
    answers: {},
  },
  {
    who: 'an account that counts from August and figures that take 2.6 seconds',
    banks: [SINCE_AUGUST],
    note: 'counts from 14 Aug',
    answers: {[PACE]: 2600},
  },
])
  for (const width of [390, 1440])
    for (const text of ['100%', '150%'])
      test(`at ${width}px and ${text} text, with ${who}, nothing shown moves on a first visit`, async ({
        page,
        bankData,
      }) => {
        test.setTimeout(20_000);
        for (const bank of banks) await bankData(bank);
        await page.setViewportSize({width, height: 900});
        await setTextSize(page, text);
        await page.clock.install({time: HOME_NOW});
        await openRecorded(page, {answers});
        await expect(home(page).spending).toContainText(note);
        await expect(home(page).latest.getByRole('link').last()).toBeVisible();
        expect(await movedPlaces(page)).toEqual([]);
      });

test('on a first visit whose figures come last, the notes come into room already kept for them, together with the sections below', async ({
  page,
  bankData,
}) => {
  test.setTimeout(20_000);
  for (const bank of LATE_BANKS) await bankData(bank);
  await page.setViewportSize({width: 390, height: 900});
  await page.clock.install({time: HOME_NOW});
  await openRecorded(page, {answers: {[PACE]: 1300}});
  await expect(home(page).heldBack).toBeVisible();
  const placed = await placedOn(page);
  const heading = placed.find(({what}) => what === 'Upcoming: h2 Upcoming')!;
  const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
  expect(heading.frame).toBeLessThanOrEqual(figure.frame);
  expect(await movedPlaces(page)).toEqual([]);
});

async function expectOneChange(page: Page, {noteShown = true} = {}) {
  const placed = await placedOn(page);
  const figures = placed.filter(({what}) => /^Spending: a (?!.* ended ).*€/.test(what));
  const changed = Math.max(...figures.map(({frame}) => frame));
  const income = placed.find(({what}) => what === 'Spending: span Income')!;
  expect(income.places).toHaveLength(2);
  expect(income.moved, 'the room changes as the new figures come').toEqual([changed]);
  const notes = placed.filter(({what}) => /Leave it out/.test(what));
  expect(notes.length > 0, 'a note about accounts behind is shown').toBe(noteShown);
  for (const {what, frame, until} of notes) expect([frame, until + 1], what).toContain(changed);
}

async function removeBank(page: Page, id: string) {
  const removed = await page.request.delete(`${API_URL}/bank-connections/${id}`, {
    data: {confirmation: 'DELETE'},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(removed.ok()).toBe(true);
}

for (const {when, at, remembered} of [
  {when: 'later that day', at: LATER_THAT_DAY, remembered: true},
  {when: 'the next morning', at: NEXT_MORNING, remembered: false},
])
  for (const {last, answers} of [
    {last: 'the figures', answers: {}},
    {last: 'the data dates', answers: COVERAGE_LAST},
  ]) {
    test(`when no account is behind any more ${when} and ${last} answer last, the notes, their room and the figures change once, together`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(20_000);
      await page.setViewportSize({width: 390, height: 900});
      const imported = new Set<string>();
      for (const bank of LATE_BANKS) imported.add((await bankData(bank)).connectionId);
      await visitWithNotes(page);
      await expect(home(page).heldBack).toBeVisible();
      for (const id of imported) await removeBank(page, id);
      await openRecorded(page, {at, answers});
      await expect(home(page).heldBack).toHaveCount(0);
      await expectOneChange(page, {noteShown: remembered});
    });

    test(`when accounts have fallen behind ${when} and ${last} answer last, the notes, their room and the figures change once, together`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(20_000);
      await page.setViewportSize({width: 390, height: 900});
      await visitWithNotes(page);
      for (const bank of LATE_BANKS) await bankData(bank);
      await openRecorded(page, {at, answers});
      await expect(home(page).heldBack).toBeVisible();
      await expectOneChange(page);
    });
  }

for (const {refresh, status, after} of [
  {refresh: 'a bank sync that ends five seconds after Home opened', status: 'RUNNING', after: 5000},
  {refresh: 'the check every thirty seconds', status: 'SUCCEEDED', after: 28_000},
] as const)
  test(`when ${refresh} brings new figures and the data dates answer last, the notes, their room and the figures change once, together`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(20_000);
    await page.setViewportSize({width: 390, height: 900});
    const imported = new Set<string>();
    for (const bank of LATE_BANKS) imported.add((await bankData(bank)).connectionId);
    const watch = await watchConnections(page);
    watch.change = () => ({syncStatus: status});
    await recordPlaces(page);
    const answers = {...NOTES_STAGGER, [PACE]: 100, '**/bank-connections/coverage?**': 1200};
    (await staggerHome(page, Object.entries(answers))).release();
    await visitWithNotes(page);
    await expect(home(page).heldBack).toBeVisible();
    for (const id of imported) await removeBank(page, id);
    watch.change = null;
    const dates = page.waitForResponse('**/bank-connections/coverage?**');
    await page.evaluate(() => window.__placed.clear());
    await skipClock(page, after);
    await (await dates).finished();
    await expect(home(page).heldBack).toHaveCount(0);
    await expectOneChange(page);
  });

test('a bank new since the last visit is named in its note from the start', async ({
  page,
  bankData,
}) => {
  test.setTimeout(20_000);
  await page.setViewportSize({width: 390, height: 900});
  await visitWithNotes(page);
  for (const bank of LATE_BANKS) await bankData(bank);
  await openRecorded(page, {
    at: LATER_THAT_DAY,
    answers: {'**/bank-connections': 1300, [PACE]: 200},
  });
  await expect(home(page).heldBack).toContainText(LATE_BANKS[0].accounts[0].alias);
  const placed = await placedOn(page);
  expect(placed.filter(({what}) => /An account/.test(what))).toEqual([]);
  await expectOneChange(page);
});

const ofAll = (request: Request) => asksForAllAccounts(new URL(request.url()).searchParams);

test('with accounts chosen, another month keeps the room of the notes until all accounts have answered for it', async ({
  page,
  bankData,
}) => {
  test.setTimeout(20_000);
  await page.goto('/');
  const url = await onlyMainAccount(page);
  await bankData(SINCE_AUGUST);
  await page.setViewportSize({width: 390, height: 900});
  await recordPlaces(page);
  await visitWithNotes(page, {text: '150%', url});
  const release = await holdRequests(page, PACE, {when: ofAll});
  await page.evaluate(() => window.__placed.clear());
  try {
    await home(page).previousPeriod.click();
    await expect(home(page).figure).toHaveText('€2,101.50');
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
  } finally {
    release();
  }
  await expectLoaded(page.getByRole('main'));
  const placed = await placedOn(page);
  expect(placed.find(({what}) => what === 'Spending: span Income')!.places).toHaveLength(1);
});

test('all accounts chosen before the figures of one have come show the figures saved for them, while they are read again', async ({
  page,
}) => {
  await visitWithNotes(page);
  const url = await onlyMainAccount(page);
  const release = await holdRequests(page, PACE);
  try {
    await page.goto(url);
    await expect.poll(() => release.held.length).toBeGreaterThan(1);
    await expect(home(page).figure).toHaveCount(0);
    await sidebar(page).navigation.getByRole('link', {name: 'Home', exact: true}).click();
    await expect(home(page).figure).toHaveText('€1,700.50', {timeout: 1000});
  } finally {
    release();
  }
});

test('with accounts chosen, nothing on Home moves the next morning when a longer note belongs to the others', async ({
  page,
  bankData,
}) => {
  test.setTimeout(20_000);
  await page.goto('/');
  const url = await onlyMainAccount(page);
  await bankData(SINCE_AUGUST);
  await page.setViewportSize({width: 390, height: 900});
  await visitWithNotes(page, {text: '150%', url});
  await expect(home(page).scopeBand).toBeVisible();
  await openRecorded(page, {at: NEXT_MORNING, answers: COVERAGE_LAST, url});
  expect(await movedPlaces(page)).toEqual([]);
});

test('with accounts chosen again after a visit to all of them that day, the notes, their room and the figures change once, together', async ({
  page,
  bankData,
}) => {
  test.setTimeout(30_000);
  await page.goto('/');
  const url = await onlyMainAccount(page);
  await page.setViewportSize({width: 390, height: 900});
  await visitWithNotes(page, {url});
  await page.clock.setSystemTime(NEXT_MORNING);
  await page.goto('/');
  await expect(home(page).figure).toBeVisible();
  await expectLoaded(page.getByRole('main'));
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
    .toMatch(/"coverage","2026-11-06"/);
  for (const bank of LATE_BANKS) await bankData(bank);
  await openRecorded(page, {
    at: new Date(NEXT_MORNING.getTime() + 3600_000),
    answers: COVERAGE_LAST,
    url,
  });
  await expectOneChange(page, {noteShown: false});
});

test('Spending waits for account names no longer than the lower sections wait for each other', async ({
  page,
  bankData,
}) => {
  for (const bank of LATE_BANKS) await bankData(bank);
  await page.setViewportSize({width: 390, height: 900});
  await recordPlaces(page);
  const release = await holdRequests(page, '**/bank-connections');
  try {
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expect(home(page).heldBack).toContainText('An account');
    await expect(home(page).section('By category')).toBeVisible();
    const placed = await placedOn(page);
    const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
    const heading = placed.find(({what}) => what === 'By category: h2 By category')!;
    expect(figure.frame).toBe(heading.frame);
  } finally {
    release();
  }
  await expect(home(page).heldBack).toContainText('Example savings for the new kitchen');
});

for (const {read, path, open, isAsked} of [
  {
    read: 'the data dates',
    path: '/bank-connections/coverage',
    open: () => Promise.resolve('/'),
    isAsked: () => true,
  },
  {
    read: 'the figures of all accounts',
    path: '/bank-transactions/spending-pace',
    open: onlyMainAccount,
    isAsked: asksForAllAccounts,
  },
])
  test(`when ${read} can't be read again the next morning, Spending shows the new figures before the last try, and nothing on Home moves`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.goto('/');
    const url = await open(page);
    for (const bank of [...LATE_BANKS, SINCE_AUGUST]) await bankData(bank);
    await page.setViewportSize({width: 390, height: 900});
    await visitWithNotes(page, {text: '150%', url});
    await errorReply(page, `**${path}?**`, {
      when: (request) => isAsked(new URL(request.url()).searchParams),
    });
    const asked = recordQueries(page, new RegExp(`${path}$`), isAsked).all;
    await openRecorded(page, {at: NEXT_MORNING, url});
    expect(asked.length).toBeLessThan(READ_TRIES);
    await expect.poll(() => asked.length, {timeout: 10_000}).toBe(READ_TRIES);
    expect(await movedPlaces(page)).toEqual([]);
  });

for (const {who, banks} of [
  {who: 'two accounts behind', banks: LATE_BANKS},
  {who: 'an account that counts from August', banks: [SINCE_AUGUST]},
])
  for (const {width, text} of [
    {width: 1440, text: '100%'},
    {width: 1000, text: '150%'},
    {width: 390, text: '100%'},
    {width: 320, text: '150%'},
  ])
    test(`at ${width}px and ${text} text, with ${who}, a repeat visit is grey exactly where Home's content comes`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(20_000);
      for (const bank of banks) await bankData(bank);
      await page.setViewportSize({width, height: 900});
      await setTextSize(page, text);
      await page.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
      await page.goto('/');
      const main = page.getByRole('main');
      const places = () =>
        main.evaluate((element) => {
          const parts = [...element.querySelectorAll('section[data-opener-part], [data-bones]')];
          const from = parts[0].getBoundingClientRect().top;
          return Object.fromEntries(
            parts.map((one) => {
              const {top, height} = one.getBoundingClientRect();
              const name = one.getAttribute('data-bones') ?? one.getAttribute('data-opener-part')!;
              return [name, {top: top - from, height}];
            }),
          );
        });
      await expect(home(page).figure).toBeVisible();
      await expectLoaded(main);
      const loaded = await places();
      const reads = await holdRequests(page, new RegExp(`^${API_URL}/(bank-|recurring-series)`));
      try {
        await page.reload();
        await expect(main.locator('[data-bones]').first()).toBeAttached();
        expect(layoutShifts(loaded, await places())).toEqual([]);
      } finally {
        reads();
      }
      await expect(home(page).figure).toBeVisible();
      await expectLoaded(main);
      expect(layoutShifts(loaded, await places())).toEqual([]);
    });
