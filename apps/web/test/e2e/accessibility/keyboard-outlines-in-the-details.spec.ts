import {expect, test} from '../../fixtures';
import {testWholeOutlines} from '../../utils/keyboard-outlines';
import {openFirstDetails} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});
test.describe.configure({mode: 'parallel'});

testWholeOutlines({
  'the details': {
    least: 5,
    open: async (page) => {
      const {bankDetails} = await openFirstDetails(page);
      await expect(bankDetails).toBeVisible();
    },
  },
  'the category step': {
    least: 3,
    open: async (page) => {
      const {category, findCategory} = await openFirstDetails(page);
      await category.click();
      await expect(findCategory).toBeVisible();
    },
  },
  'the note step': {
    least: 3,
    open: async (page) => {
      const {note, noteText} = await openFirstDetails(page);
      await note.click();
      await expect(noteText).toBeVisible();
    },
  },
});
