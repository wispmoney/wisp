import type {Page} from '@playwright/test';

export function sidebar(page: Page) {
  const navigation = page.getByRole('navigation', {name: 'Primary'}).filter({visible: true});
  return {
    navigation,
    addData: page.getByRole('button', {name: 'Add data'}).filter({visible: true}).first(),
    settings: page.getByRole('link', {name: 'Settings', exact: true}),
    link: (name: string) => navigation.getByRole('link', {name, exact: true}),
  };
}
