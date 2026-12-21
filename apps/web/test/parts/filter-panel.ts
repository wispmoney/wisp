import type {Page} from '@playwright/test';

const FOLDED = ['Category source', 'Sort by'];

export function filterPanel(page: Page) {
  const trigger = page.getByRole('button', {name: /^Filters/});
  const showButton = page.getByRole('button', {name: /^Show ([\d,]+ )?transactions?$/});
  const root = page.getByRole('dialog').filter({has: showButton});
  const show = root.getByRole('button', {name: /^Show ([\d,]+ )?transactions?$/});
  const back = root.getByRole('button', {name: 'Back', exact: true});
  const more = root.getByRole('button', {name: 'More filters and sorting'});
  const heading = (title: string) =>
    root.getByRole('heading', {name: title, exact: true, level: 2});
  const facets = root.locator('[data-facet]');
  const facet = (title: string) => facets.filter({has: page.getByText(title, {exact: true})});
  return {
    trigger,
    root,
    show,
    back,
    more,
    heading,
    reset: root.getByRole('button', {name: 'Reset', exact: true}),
    facets,
    facet,
    choice: (name: string) => root.getByRole('button', {name, exact: true}),
    option: (name: string) => root.getByRole('option', {name, exact: true}),
    async open(title: string) {
      if (!(await root.isVisible())) await trigger.click();
      await root.waitFor();
      if (await back.isVisible()) await back.click();
      await heading('Filters').waitFor();
      if (FOLDED.includes(title) && (await more.isVisible())) await more.click();
      await facet(title).click();
      await heading(title).waitFor();
      return root;
    },
    async close() {
      await show.click();
      await root.waitFor({state: 'hidden'});
    },
  };
}
