import type {Page} from '@playwright/test';

import {API_URL, expect, test} from '../../fixtures';
import {expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {errorReply} from '../../utils/api-mocks';
import {busyPage, pressTryTheDemo, startDemo} from '../../utils/demo';
import {becomeOperator, setDemo} from '../../utils/operator';

const OPEN = {demoOpen: true, demoLimit: 2000};

test.beforeEach(async ({page, freshAccount}) => {
  await becomeOperator(page.request, freshAccount);
  await setDemo(page.request, OPEN);
});

test.afterEach(({page}) => setDemo(page.request, OPEN));

async function expectBusy(visitor: Page) {
  await pressTryTheDemo(visitor, '/demo?ref=example-newsletter');
  await expect(busyPage(visitor)).toBeVisible();
  await expect(visitor).toHaveURL(/\/busy\?ref=example-newsletter$/);
}

test('the operator closes the demo and sets its limit, visitors get the busy page, and the log lists each change', async ({
  page,
  browser,
  freshAccount,
}) => {
  test.setTimeout(30_000);
  const visitor = await (await browser.newContext()).newPage();
  const main = page.getByRole('main');
  const open = main.getByRole('switch', {name: 'Demo open'});
  const limit = main.getByRole('spinbutton', {name: 'Demos at once'});
  const controls = main.getByRole('region', {name: 'Controls'});
  const save = controls.getByRole('button', {name: 'Save limit'}).last();
  const changes = main.getByRole('list', {name: 'Latest changes'}).getByRole('listitem');
  const expectLogged = (change: string) =>
    expect(changes.first()).toHaveText(
      new RegExp(`^${change}.* by ${freshAccount.email.toLowerCase()}$`),
    );

  await startDemo(visitor);
  await page.goto('/stats');
  await expect(controls.getByText(/^[1-9][\d,]* demos? exists? now\./)).toBeVisible();

  await errorReply(page, `${API_URL}/operator/settings`, {
    status: 503,
    method: 'PATCH',
    times: 1,
  });
  await open.click();
  await expectSaidOnce(page, failureAtButton(page, "Couldn't save. Try again."));
  await expect(open).toBeChecked();
  await open.click();
  await expect(open).not.toBeChecked();
  await expect(open).toHaveAccessibleDescription('Visitors see the busy page.');
  await expectLogged('Demo Closed');
  await visitor.context().clearCookies();
  await expectBusy(visitor);

  await open.click();
  await expect(open).toBeChecked();
  await expectLogged('Demo Opened');
  await limit.fill('0');
  await save.click();
  await expect(controls.getByText('Limit saved: 0 at once.')).toBeVisible();
  await expectLogged('Demos at once 0');
  await expectBusy(visitor);
  await visitor.context().close();
});
