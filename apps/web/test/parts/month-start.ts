import type {Page} from '@playwright/test';

import {settingsDialog} from './settings-dialog';

export function monthStart(page: Page) {
  const row = settingsDialog(page).root.getByRole('button', {name: /^Month start /});
  const sheet = page.getByRole('dialog', {name: 'Month start'});
  return {
    row,
    sheet,
    day: (name: string) => sheet.getByRole('radio', {name, exact: true}),
    save: sheet.getByRole('button', {name: /^(Save|Try again)$/}),
    submit: sheet.getByRole('button', {name: /^(Save|Saving…|Try again|Offline.+)$/}),
  };
}
