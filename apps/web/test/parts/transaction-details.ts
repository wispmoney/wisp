import type {Page} from '@playwright/test';

export function transactionDetails(page: Page) {
  const root = page
    .getByRole('complementary', {name: 'Transaction details'})
    .or(
      page
        .getByRole('dialog')
        .filter({has: page.getByText('Payment summary and editable transaction details')}),
    );
  return {
    root,
    heading: (name: string) => root.getByRole('heading', {name, exact: true}),
    close: root.getByRole('button', {name: 'Close transaction details'}),
  };
}
