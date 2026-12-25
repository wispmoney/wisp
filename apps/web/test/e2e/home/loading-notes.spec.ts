import type {Page, Request} from '@playwright/test';

import {HOME_NOW, lateSavingsHome, paid, standingOutHome} from '../../data/home-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, home, test} from '../../fixtures';
import {errorReply, holdRequests, requestsSeen} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {
  movedPlaces,
  onlyMainAccount,
  placedOn,
  recordPlaces,
  setTextSize,
  staggerHome,
} from '../../utils/placed';

test.use({timezoneId: 'Europe/Amsterdam'});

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

const NOTES_STAGGER: Record<string, number> = {
  '**/bank-connections': 100,
  '**/bank-transactions/spending-pace?**': 600,
  '**/bank-connections/coverage?**': 450,
  '**/recurring-series?**': 200,
  '**/bank-transactions/review-counts': 300,
  '**/bank-transactions/stands-out?**': 400,
  '**/bank-transactions?**': 500,
};
const COVERAGE_LAST = {'**/bank-connections/coverage?**': 1000};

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

const twoFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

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
  await expect(home(page).section('Latest transactions')).toContainText('Example Furniture');
  await expectLoaded(page.getByRole('main'));
  await (await dates).finished();
  await twoFrames(page);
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
      const heading = placed.find(({what}) => what === 'Needs you: h2 Needs you')!;
      const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
      expect(heading.frame, 'the sections stand there before the figures').toBeLessThan(
        figure.frame,
      );
    });

for (const {who, banks, note} of [
  {who: 'two accounts behind', banks: LATE_BANKS, note: 'Leave out'},
  {who: 'an account that counts from August', banks: [SINCE_AUGUST], note: 'counts from 14 Aug'},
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
        await openRecorded(page);
        await expect(home(page).spending).toContainText(note);
        await expect(page.getByRole('button', {name: 'Arrange Home'})).toBeVisible();
        expect(await movedPlaces(page)).toEqual([]);
      });

test('on a first visit whose figures come after the lower sections, the notes come into room already kept for them', async ({
  page,
  bankData,
}) => {
  test.setTimeout(20_000);
  for (const bank of LATE_BANKS) await bankData(bank);
  await page.setViewportSize({width: 390, height: 900});
  await page.clock.install({time: HOME_NOW});
  await openRecorded(page, {answers: {'**/bank-transactions/spending-pace?**': 1300}});
  await expect(home(page).heldBack).toBeVisible();
  const placed = await placedOn(page);
  const heading = placed.find(({what}) => what === 'Coming up: h2 Coming up')!;
  const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
  expect(heading.frame).toBeLessThan(figure.frame);
  expect(await movedPlaces(page)).toEqual([]);
});

async function expectOneChange(page: Page) {
  await twoFrames(page);
  const placed = await placedOn(page);
  const figures = placed.filter(({what}) => /^Spending: a .*€/.test(what));
  const changed = Math.max(...figures.map(({frame}) => frame));
  const income = placed.find(({what}) => what === 'Spending: span Income')!;
  expect(income.places).toHaveLength(2);
  expect(income.moved, 'the room changes as the new figures come').toEqual([changed]);
  for (const {what, frame, until} of placed.filter(({what}) => /Leave out/.test(what)))
    expect([frame, until + 1], what).toContain(changed);
}

async function removeBank(page: Page, id: string) {
  const removed = await page.request.delete(`${API_URL}/bank-connections/${id}`, {
    data: {confirmation: 'DELETE'},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(removed.ok()).toBe(true);
}

for (const {when, at} of [
  {when: 'later that day', at: LATER_THAT_DAY},
  {when: 'the next morning', at: NEXT_MORNING},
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
      await expectOneChange(page);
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
  await expectOneChange(page);
});

test('Spending waits for account names no longer than the lower sections wait for each other', async ({
  page,
  bankData,
}) => {
  for (const bank of LATE_BANKS) await bankData(bank);
  await recordPlaces(page);
  const release = await holdRequests(page, '**/bank-connections');
  try {
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expect(home(page).heldBack).toContainText('An account');
    await expect(home(page).section('Coming up')).toBeVisible();
    const placed = await placedOn(page);
    const figure = placed.find(({what}) => /^Spending: a .*€/.test(what))!;
    const heading = placed.find(({what}) => what === 'Coming up: h2 Coming up')!;
    expect(figure.frame).toBe(heading.frame);
  } finally {
    release();
  }
  await expect(home(page).heldBack).toContainText('Example savings for the new kitchen');
});

const TRIES = 4;

for (const {read, path, open, when} of [
  {
    read: 'the data dates',
    path: '/bank-connections/coverage',
    open: () => Promise.resolve('/'),
    when: () => true,
  },
  {
    read: 'the figures of all accounts',
    path: '/bank-transactions/spending-pace',
    open: onlyMainAccount,
    when: (request: Request) => !new URL(request.url()).searchParams.has('scope[bankAccountIds][]'),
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
    await errorReply(page, `**${path}?**`, {when});
    const asked = requestsSeen(
      page,
      (request) => request.url().includes(`${path}?`) && when(request),
    );
    await openRecorded(page, {at: NEXT_MORNING, url});
    expect(asked.length).toBeLessThan(TRIES);
    await expect.poll(() => asked.length, {timeout: 10_000}).toBe(TRIES);
    expect(await movedPlaces(page)).toEqual([]);
  });

test('opened offline the next morning, Home keeps the room of the notes until the figures come, back online', async ({
  page,
  context,
  bankData,
}) => {
  test.setTimeout(30_000);
  for (const bank of [...LATE_BANKS, SINCE_AUGUST]) await bankData(bank);
  await page.setViewportSize({width: 390, height: 900});
  await visitWithNotes(page, {text: '150%'});
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), {timeout: 10_000})
    .toBe(true);
  await page.clock.setSystemTime(NEXT_MORNING);
  await recordPlaces(page);
  await context.setOffline(true);
  await page.goto('/');
  await expect(home(page).spending).toContainText("You're offline");
  const release = await holdRequests(page, '**/bank-transactions/spending-pace?**');
  const income = home(page).spending.getByText('Income', {exact: true}).filter({visible: true});
  try {
    await context.setOffline(false);
    await expect(income).toBeVisible();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
  } finally {
    release();
  }
  await expect(home(page).figure).toBeVisible();
  const placed = await placedOn(page);
  expect(placed.find(({what}) => what === 'Spending: span Income')!.places).toHaveLength(1);
});
