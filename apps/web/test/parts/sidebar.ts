import type {Page} from '@playwright/test';

export function sidebar(page: Page) {
  const topBar = page.getByRole('banner');
  const navigation = page.getByRole('navigation', {name: 'Primary'}).filter({visible: true});
  return {
    topBar,
    wordmark: topBar.getByRole('link', {name: 'Wisp home'}),
    navigation,
    current: navigation.locator('[aria-current="page"]').filter({visible: true}),
    addData: page.getByRole('button', {name: 'Add data'}).filter({visible: true}).first(),
    settings: page.getByRole('link', {name: 'Settings', exact: true}),
    link: (name: string) => navigation.getByRole('link', {name, exact: true}),
    item: (name: string) => navigation.getByRole('link', {name: new RegExp(`^${name}`)}),
  };
}
