import {VERIFIED_USER_AUTH_FILE} from '../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../constants/seed.constants';
import {test} from '../fixtures';

test.use({storageState: VERIFIED_USER_AUTH_FILE});
test('probe', async ({page}) => {
  test.setTimeout(60000);
  await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  for (const width of [1280, 393]) {
    await page.setViewportSize({width, height: 800});
    await page.goto(process.env.PROBE_PATH ?? '/transactions');
    await page.getByTestId(/^bank-transaction-row-/).first().waitFor();
    console.log(`=== ${width}\n` + (await page.locator('body').ariaSnapshot()));
  }
});
