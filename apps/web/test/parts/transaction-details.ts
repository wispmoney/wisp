import type {Page} from '@playwright/test';

export function transactionDetails(page: Page) {
  const root = page
    .getByRole('complementary', {name: 'Transaction details'})
    .or(
      page
        .getByRole('dialog')
        .filter({has: page.getByText('Payment summary and editable transaction details')}),
    );
  const category = root.getByRole('combobox', {name: 'Transaction category'});
  const categoryControl = root
    .getByRole('definition')
    .filter({has: page.getByRole('combobox', {name: 'Transaction category'})});
  const history = root.getByRole('region', {name: 'History', exact: true});
  return {
    root,
    heading: (name: string) => root.getByRole('heading', {name, exact: true}),
    title: root.getByRole('heading', {level: 2}).first(),
    close: root.getByRole('button', {name: 'Close transaction details'}),
    amount: root.locator('header').getByRole('paragraph').nth(1),
    category,
    categoryControl,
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
    leaveOut: root.getByRole('switch', {name: 'Leave out of totals'}),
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
