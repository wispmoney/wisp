import type {Locator, Page} from '@playwright/test';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CATEGORY_CELL = ':scope > span > span[aria-hidden] + span';
const DETAIL_LINE = ':scope > span > span > span.truncate ~ span:last-child';

function partsOf(root: Locator, open: Locator) {
  const line = open.locator(`${CATEGORY_CELL}, ${DETAIL_LINE}`).filter({visible: true});
  return {
    root,
    open,
    line,
    account: open.locator(':scope > span:nth-last-child(2) > span:only-child'),
    amount: open.locator('.figure').first(),
    amounts: open.locator('.figure'),
    leftOut: line.filter({hasText: /(^|· )(Left out|Hidden account)(\s·|$)/}),
    waiting: line.filter({hasText: /(^|· )Waiting(\s·|$)/}),
    pending: open.locator('[data-sign=pending]'),
    tile: root.getByTestId('merchant-logo-tile').or(open.locator('span.contents > *')),
    categoryMark: open.locator('xpath=./span/span[@aria-hidden][following-sibling::span]'),
  };
}

export function rowParts(root: Locator) {
  return {...partsOf(root, root.getByRole('button')), select: root.getByRole('checkbox')};
}

export function transactionRow(scope: Page | Locator, title: string) {
  const page = 'mainFrame' in scope ? scope : scope.page();
  const name = {name: `Select ${title}`, exact: true};
  const root = scope
    .getByRole('listitem')
    .filter({has: page.getByRole('checkbox', {...name, includeHidden: true})});
  const open = root.getByRole('button', {name: new RegExp(`^${escaped(title)}[ ,]`)});
  return {...partsOf(root, open), select: root.getByRole('checkbox', name)};
}
