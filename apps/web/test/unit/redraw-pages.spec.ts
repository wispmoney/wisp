import {expect, test} from 'vitest';

import {redrawPagesWithAmounts} from '../../src/utils/redraw-pages';

test('a page asks to be loaded only until its own code has loaded', () => {
  const load = () => Promise.resolve();
  const Page: {(): null; preload?: () => Promise<void>} = Object.assign(() => null, {
    preload: load,
  });
  const options = {component: Page};
  const route = {options, update: (next: typeof options) => Object.assign(options, next)};
  redrawPagesWithAmounts({routesById: {'/': route}});
  expect(options.component).not.toBe(Page);
  expect(options.component.preload).toBe(load);
  Page.preload = undefined;
  expect(options.component.preload).toBeUndefined();
});
