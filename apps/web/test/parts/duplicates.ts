import type {Page} from '@playwright/test';

import {addDataPage} from './add-data-page';

export function duplicates(page: Page) {
  const {root, heading} = addDataPage(page);
  return {
    question: heading('Is this the same transaction?'),
    inFile: root
      .locator('div')
      .filter({has: page.getByRole('heading', {name: /^In the file/})})
      .last(),
    place: root.getByText(/^[\d,]+ of [\d,]+$/),
    onlyMatch: root.getByRole('group', {name: /^(Already in Wisp|Your bank also sent)$/}),
    matches: root.getByRole('radio'),
    match: (name: string | RegExp) => root.getByRole('radio', {name}),
    same: root.getByRole('button', {name: 'Yes, the same'}),
    separate: root.getByRole('button', {name: /^(No, it's another one|Add separately|Keep it)$/}),
    previous: root.getByRole('button', {name: 'Previous'}),
    later: root.getByRole('button', {name: 'Check later'}),
    saving: heading('Save your answers'),
    answers: root.getByRole('list', {name: 'Your answers'}).getByRole('listitem'),
    save: root.getByRole('button', {name: /^(Save( \d+)? answers?|Saving…|Try again)$/}),
    matchesFold: root.getByRole('button', {name: /^Your matches/}),
    decided: root.getByRole('list', {name: 'Your matches'}).getByRole('listitem'),
    async open(count: number) {
      await page
        .getByRole('region', {name: 'Imports'})
        .getByRole('button', {name: /files?\s·/})
        .filter({hasText: 'possible duplicate'})
        .click();
      await root.getByRole('button', {name: new RegExp(`^${count} possible duplicates?`)}).click();
      await heading('Is this the same transaction?').waitFor();
    },
  };
}
