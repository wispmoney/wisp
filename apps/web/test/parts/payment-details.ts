import type {Page} from '@playwright/test';

export function paymentDetails(page: Page) {
  const root = page
    .getByRole('complementary', {name: 'Recurring payment'})
    // Radix: a dialog's title replaces its aria-label as its accessible name.
    .or(page.locator('[role="dialog"][aria-label="Recurring payment"]'));
  const category = root.getByRole('combobox', {name: 'Transaction category'});
  const categoryControl = root
    .getByRole('definition')
    .filter({has: page.getByRole('combobox', {name: 'Transaction category'})});
  const history = root.getByRole('region', {name: 'History', exact: true});
  const leaveOut = root.getByRole('switch', {name: 'Leave out of totals'});
  const ownTransfer = root.getByRole('switch', {name: 'Own transfer'});
  return {
    root,
    scroller: root.locator('[data-radix-scroll-area-viewport]').filter({visible: true}),
    heading: (name: string) => root.getByRole('heading', {name, exact: true}),
    title: root.locator('header').getByRole('heading', {level: 2}).first(),
    back: root.getByRole('button', {name: 'Back to recurring payment'}),
    close: root.getByRole('button', {name: 'Close transaction details'}),
    amount: root.locator('header').getByRole('paragraph').nth(1),
    category,
    categoryControl,
    categoryRow: categoryControl.locator('xpath=..'),
    categoryStatus: categoryControl.getByRole('status'),
    property: (label: string) =>
      root
        .locator('div')
        .filter({has: page.getByRole('term').getByText(label, {exact: true})})
        .last(),
    note: root.getByRole('textbox', {name: 'Note'}),
    addTag: root.getByRole('button', {name: 'Add tag'}),
    tags: root.getByRole('list', {name: 'Tags'}),
    bankDetails: root.getByRole('button', {name: 'Bank details', exact: true}),
    leaveOut,
    leftOutSetting: leaveOut.locator('xpath=..'),
    ownTransfer,
    ownTransferSetting: ownTransfer.locator('xpath=..'),
    merchant: root.getByRole('button', {name: /^Merchant /}),
    series: root.getByRole('link', {name: /^Recurring payment /}),
    otherSide: root.getByRole('link', {name: /^Open the other side: /}),
    history,
    months: history.getByRole('table'),
    readout: history
      .getByRole('heading', {name: 'History', exact: true})
      .locator('xpath=following-sibling::div[1]/p'),
    paymentsAround: history.getByRole('list', {name: 'Payments around this one'}),
  };
}
