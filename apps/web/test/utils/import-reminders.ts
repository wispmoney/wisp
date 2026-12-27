import type {Page} from '@playwright/test';
import type {ImportReminder, ImportReminderList, ImportReminderUpdate} from '@wisp/contracts';

import {API_URL} from '../fixtures';
import {fulfillJson} from './api-mocks';

export const REMINDERS = `${API_URL}/import-reminders`;

export const reminder = (
  bankAccountId: string,
  fields: Partial<ImportReminder> = {},
): ImportReminder => ({
  bankAccountId,
  lastImportedAt: '2026-11-12T09:30:00.000Z',
  outOfDate: false,
  day: null,
  paused: false,
  nextEmailDate: null,
  ...fields,
});

export async function mockReminders(page: Page, reminders: ImportReminder[]) {
  const saves: {id: string; day: number | null}[] = [];
  await page.route(REMINDERS, (route) => fulfillJson<ImportReminderList>(route, {reminders}));
  await page.route(`${REMINDERS}/*`, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    const {day} = route.request().postDataJSON() as ImportReminderUpdate;
    saves.push({id, day});
    const saved = reminder(id, {
      day,
      nextEmailDate: day === null ? null : `2026-12-${String(day).padStart(2, '0')}`,
    });
    reminders.splice(
      reminders.findIndex(({bankAccountId}) => bankAccountId === id),
      1,
      saved,
    );
    return fulfillJson<ImportReminder>(route, saved);
  });
  return saves;
}
