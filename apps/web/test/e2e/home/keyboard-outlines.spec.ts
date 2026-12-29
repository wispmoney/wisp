import {expect, home, test} from '../../fixtures';
import {testWholeOutlines} from '../../utils/keyboard-outlines';

test.use({timezoneId: 'Europe/Amsterdam'});
test.describe.configure({mode: 'parallel'});

testWholeOutlines({
  Home: {
    least: 12,
    open: async (page) => {
      await page.goto('/');
      await expect(home(page).figure).toBeVisible();
    },
  },
});
