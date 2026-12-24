import {expect, test, transactionDetails, transactionRow} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';
import {atLargeText} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

type Details = ReturnType<typeof transactionDetails>;

const COFFEE = 'Coffee shop';

test.describe('on a touch phone 320 px wide at 150% text', () => {
  test.use({viewport: {width: 320, height: 640}, hasTouch: true, isMobile: true});

  for (const {step, open, save, retry, failure, saved} of [
    {
      step: 'note',
      open: async ({note, noteText}: Details) => {
        await note.tap();
        await noteText.fill('Two coffees');
      },
      save: 'Save note',
      retry: "Couldn't save · Try again",
      failure: "Couldn't save the note.",
      saved: ({note}: Details) => expect(note).toHaveText('NoteTwo coffees'),
    },
    {
      step: 'tag',
      open: async ({tags, findTag, option, button}: Details) => {
        await tags.tap();
        await findTag.fill('Example trip');
        await button('Add "Example trip"').tap();
        await expect(option('Example trip')).toHaveAttribute('aria-selected', 'true');
      },
      save: 'Save tags',
      retry: "Couldn't save · Try again",
      failure: "Couldn't save the tags.",
      saved: ({tags}: Details) => expect(tags).toContainText('Example trip'),
    },
    {
      step: 'In totals',
      open: ({inTotals}: Details) => inTotals.tap(),
      save: /^Left out/,
      retry: /^Left out/,
      failure: "Couldn't save how this transaction counts.",
      saved: ({inTotals}: Details) => expect(inTotals).toHaveText('In totalsLeft out'),
    },
  ])
    test(`a refused ${step} change shows once in the open sheet, and a tap on Try again saves it`, async ({
      page,
      bankData,
    }) => {
      await bankData({
        accounts: [
          {transactions: [{amount: '-4.50', bookingDate: '2026-08-24', description: COFFEE}]},
        ],
      });
      let failing = true;
      await errorReply(page, '**/bank-transactions/*/*', {
        when: (request) => failing && ['PATCH', 'PUT'].includes(request.method()),
      });
      await page.goto('/transactions');
      await atLargeText(page, async () => {
        await transactionRow(page, COFFEE).open.tap();
        const details = transactionDetails(page);
        await open(details);
        await details.button(save).tap();
        const shown = details.root.getByText(failure).filter({visible: true});
        await expect(shown.first()).toBeInViewport({ratio: 1});
        await expect(shown).toHaveCount(1);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);
        failing = false;
        await details.button(retry).tap();
        await saved(details);
      });
    });
});
