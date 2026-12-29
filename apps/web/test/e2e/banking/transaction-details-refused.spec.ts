import {expect, test, transactionDetails, transactionRow} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {atLargeText} from '../../utils/layout';
import {slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {REFUSED, UNDO_URL} from '../../utils/transaction-correction';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const ON_ITS_LABEL = {x: 24, y: 24};
type Details = ReturnType<typeof transactionDetails>;

const COFFEE = 'Coffee shop';

test.describe('on a touch phone 320 px wide at 150% text', () => {
  test.use({viewport: {width: 320, height: 640}, hasTouch: true, isMobile: true});

  for (const {step, open, save, retry, failure, saved} of [
    {
      step: 'category',
      open: async ({category, option}: Details) => {
        await category.tap({position: {x: 24, y: 24}});
        await option('Groceries').tap();
      },
      save: 'Update 1 transaction',
      retry: "Couldn't save · Try again",
      failure: "Couldn't save the change. Nothing was changed.",
      saved: ({category}: Details) => expect(category).toContainText('Groceries'),
    },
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
      open: ({inTotals}: Details) => inTotals.tap({position: ON_ITS_LABEL}),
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
        ...REFUSED,
        when: (request) => failing && ['PATCH', 'PUT'].includes(request.method()),
      });
      await page.goto('/transactions');
      await atLargeText(page, async () => {
        await transactionRow(page, COFFEE).open.tap();
        const details = transactionDetails(page);
        await open(details);
        await details.button(save).tap();
        const again = details.button(retry);
        await expect(again).toContainText("Couldn't save");
        await expect(again).toBeInViewport({ratio: 1});
        await expect(details.root.getByText(failure)).toHaveCount(1);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);
        failing = false;
        await again.tap();
        await saved(details);
      });
    });
});

for (const {kind, choose, change, isKept} of [
  {
    kind: 'note',
    choose: async ({note, noteText}: Details) => {
      await note.click();
      await noteText.fill('Two coffees');
    },
    change: ({noteText}: Details) => noteText.fill('Three coffees'),
    isKept: async ({note, noteText}: Details) => {
      await note.click();
      await expect(noteText).toHaveValue('Three coffees');
    },
  },
  {
    kind: 'tags',
    choose: async ({tags, option}: Details) => {
      await tags.click();
      await option('Example trip').click();
    },
    change: ({option}: Details) => option('Example work').click(),
    isKept: async ({tags, option}: Details) => {
      await tags.click();
      await expect(option('Example work')).toHaveAttribute('aria-selected', 'true');
    },
  },
])
  test(`a refused save of the ${kind} is Save ${kind} again once they are changed, and Back keeps the change`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: [
            {amount: '-4.50', bookingDate: '2026-08-24', description: COFFEE},
            {
              amount: '-9.50',
              bookingDate: '2026-08-23',
              description: 'Example Shop',
              tags: [
                {name: 'Example trip', color: 'blue'},
                {name: 'Example work', color: 'teal'},
              ],
            },
          ],
        },
      ],
    });
    await errorReply(page, `**/bank-transactions/*/${kind}`, {times: 1});
    await page.goto('/transactions');
    await transactionRow(page, COFFEE).open.click();
    const details = transactionDetails(page);
    await choose(details);
    await details.button(`Save ${kind}`).click();
    await expect(details.root.getByRole('alert')).toHaveText(`Couldn't save the ${kind}.`);
    await change(details);
    await expect(details.button(`Save ${kind}`)).toBeEnabled();
    await expect(details.root.getByRole('alert')).toHaveCount(0);
    await details.back.click();
    await isKept(details);
  });

const recategorize = async ({category, option, button}: Details) => {
  await category.click();
  await option('Groceries').click();
  await button('Update 1 transaction').click();
};

for (const {what, url, save, says} of [
  {
    what: 'a note',
    url: '**/bank-transactions/*/note',
    save: async ({note, noteText, button}: Details) => {
      await note.click();
      await noteText.fill('Two coffees');
      await button('Save note').click();
    },
    says: "Couldn't save the note. Write it again.",
  },
  {
    what: 'a new tag',
    url: '**/tags',
    save: async ({tags, findTag, button}: Details) => {
      await tags.click();
      await findTag.fill('Example trip');
      await button('Add "Example trip"').click();
    },
    says: "Couldn't create the tag. Try again.",
  },
  {
    what: 'an In totals change',
    url: '**/left-out-of-totals',
    save: async ({inTotals, totalsChoice}: Details) => {
      await inTotals.click();
      await totalsChoice('Left out').click();
    },
    says: "Couldn't save how this transaction counts. Try again.",
  },
  {
    what: 'a category',
    url: '**/bank-transactions/*/category',
    save: recategorize,
    says: "Couldn't save the change. Nothing was changed.",
  },
  {
    what: 'an Undo',
    url: UNDO_URL,
    save: async (details: Details) => {
      await recategorize(details);
      await details.undo.click();
    },
    says: "Couldn't undo the change.",
  },
])
  test(`${what} refused while the details are closing says so once in a notice`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {transactions: [{amount: '-4.50', bookingDate: '2026-08-24', description: COFFEE}]},
      ],
    });
    await page.goto('/transactions');
    await transactionRow(page, COFFEE).open.click();
    const details = transactionDetails(page);
    await expect(details.root).toBeVisible();
    await slowStepsBack(page);
    const release = await holdRequests(page, url, {
      when: (request) => request.method() !== 'GET',
      then: (route) => route.fulfill({status: 422}),
    });
    try {
      await save(details);
      await expect.poll(() => release.held.length).toBe(1);
      await details.close.click();
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText(says);
    await expect(details.root).toBeHidden();
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  });
