import type {Page} from '@playwright/test';

const STEP =
  /^(Transaction|Category|Review changes|Note|Tags|In totals|Merchant|Week by week|Month by month|Year by year)$/;

export function transactionDetails(page: Page) {
  const root = page
    .getByRole('complementary', {name: 'Transaction details'})
    .or(
      page.getByRole('dialog', {name: STEP}).filter({
        hasNot: page.getByRole('button', {name: /^Show ([\d,]+ )?transactions?$/}),
      }),
    )
    .or(
      page
        .getByRole('complementary', {name: /^(Upcoming|Details|Top merchants|Account details)$/})
        .getByRole('complementary', {name: STEP}),
    );
  const title = root.getByRole('heading', {level: 3}).first();
  const button = (name: string | RegExp) =>
    root.getByRole('button', {name, exact: typeof name === 'string'});
  const field = (label: string) => root.getByText(label, {exact: true}).locator('xpath=..');
  const paymentsAround = root.getByRole('region', {
    name: /^(Payments|Transactions) around this one$/,
  });
  return {
    root,
    heading: (name: string) => root.getByRole('heading', {name, exact: true}),
    title,
    step: root.getByRole('heading', {level: 2}),
    message: root.locator('p[aria-hidden]'),
    facts: title.locator('xpath=following-sibling::p[1]'),
    amount: title.locator('xpath=following-sibling::p[2]'),
    button,
    alert: root.getByRole('alert').filter({hasText: /./}),
    close: button('Close'),
    back: button('Back'),
    undo: button('Undo'),
    field,
    category: button(/^(Category|Updated|\d+ updated|No change|Undone)/),
    tags: button(/^Tags/),
    note: button(/^Note/),
    inTotals: button(/^(In totals|Type)/),
    totalsChoices: root.getByRole('group', {name: 'How should this count?'}).getByRole('button'),
    totalsChoice: (label: string) =>
      root
        .getByRole('group', {name: 'How should this count?'})
        .getByRole('button', {name: new RegExp(`^${label}`)}),
    otherSide: button(/^Other side/),
    series: root.getByRole('link', {name: /^Recurring (payment|income)/}),
    merchant: button(/^Merchant/),
    around: paymentsAround,
    aroundRows: paymentsAround.getByRole('listitem').getByRole('link'),
    allAround: paymentsAround.getByRole('link', {name: /^All [\d,]+\s(payments|transactions)$/}),
    bankDetails: button('Bank details'),
    bankFact: (label: string) =>
      root.getByRole('term').getByText(label, {exact: true}).locator('xpath=following-sibling::dd'),
    categoryReason: root.getByText(
      /^(Suggested by AI|Based on your choices|Couldn't be categorized|Will be categorized from)/,
    ),
    findCategory: root.getByRole('combobox', {name: 'Find category'}),
    option: (name: string) => root.getByRole('option', {name, exact: true}),
    similar: root.getByRole('group', {name: /similar transactions?$/}),
    effect: root.getByRole('region', {name: /\s· All accounts$/}),
    update: button(/^Update \d+ transactions?$/),
    noteText: root.getByRole('textbox', {name: /^Note for /}),
    findTag: root.getByRole('combobox', {name: 'Find or add a tag'}),
  };
}
