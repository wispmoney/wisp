import type {Page} from '@playwright/test';

export function preferencesSettings(page: Page) {
  const settings = page.getByRole('region', {name: 'Settings', exact: true});
  const timeZone = settings.getByRole('button', {name: /^Time zone /});
  return {
    timeZone,
    async chooseTimeZone(search: string, label: string) {
      await timeZone.click();
      const picker = page.getByRole('dialog', {name: 'Time zone'});
      await picker.getByRole('combobox', {name: 'Search by city or region'}).fill(search);
      await picker.getByRole('option', {name: label}).click();
    },
  };
}
