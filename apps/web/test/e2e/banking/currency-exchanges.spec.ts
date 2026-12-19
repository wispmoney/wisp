import {OWN_TRANSFER_USER_AUTH_FILE} from '../../constants/auth.constants';
import {expect, test} from '../../fixtures';
import {boxOf, pageScroller, wheelPage} from '../../utils/layout';
import {transactionDetails} from '../../utils/transaction-details';

const EXCHANGE_OUTGOING_ID = '00000000-0000-4000-8000-000000000111';
const EXCHANGE_INCOMING_ID = '00000000-0000-4000-8000-000000000112';
const UNMATCHED_EXCHANGE_ID = '00000000-0000-4000-8000-000000000113';

test.describe('currency exchanges', () => {
  test.use({storageState: OWN_TRANSFER_USER_AUTH_FILE});

  test('links the other side of an exchange both ways', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 400});
    await page.goto(`/transactions?transactionId=${EXCHANGE_OUTGOING_ID}`);
    const details = transactionDetails(page);
    await expect(details.getByTestId('transaction-amount')).toHaveText('-€80.00');
    await expect(details.getByText('Currency exchange').first()).toBeVisible();
    await expect(details.getByRole('button', {name: /^Category/})).toHaveCount(0);
    await expect(details.getByTestId('transaction-in-totals')).toContainText('Currency exchange');

    const otherSide = details.getByTestId('movement-counterpart');
    await expect(otherSide).toContainText('Revolut');
    await expect(otherSide).toContainText('$92.00');
    const scroller = pageScroller(page);
    await expect(page.getByTestId(/^bank-transaction-row-/).first()).toBeVisible();
    await wheelPage(page.getByTestId(/^bank-transaction-row-/).first(), 4000);
    const listTop = await scroller.evaluate((element) => element.scrollTop);
    expect(listTop).toBeGreaterThan(0);
    await otherSide.click();

    await expect(page).toHaveURL(new RegExp(`transactionId=${EXCHANGE_INCOMING_ID}`));
    await expect(details.getByTestId('transaction-amount')).toContainText('92');
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(listTop);
    await expect(details.getByTestId('movement-counterpart')).toContainText('€80.00');
    await details.getByTestId('movement-counterpart').click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${EXCHANGE_OUTGOING_ID}`));
  });

  test('says when the other side is not matched', async ({page}) => {
    await page.goto(`/transactions?transactionId=${UNMATCHED_EXCHANGE_ID}`);
    const details = transactionDetails(page);
    await expect(details.getByText('Not matched')).toBeVisible();
    await expect(details.getByTestId('movement-counterpart')).toHaveCount(0);
  });

  test('fits the other side on a phone', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${EXCHANGE_OUTGOING_ID}`);
    const otherSide = transactionDetails(page).getByTestId('movement-counterpart');
    await expect(otherSide).toBeVisible();
    await expect
      .poll(() =>
        otherSide.evaluate((element) =>
          [...element.querySelectorAll('span')].every(
            (span) => span.scrollWidth <= span.clientWidth,
          ),
        ),
      )
      .toBe(true);
    expect((await boxOf(otherSide)).width).toBeLessThanOrEqual(393);
  });
});
