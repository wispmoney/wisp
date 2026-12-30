import type {AnyRouter} from '@tanstack/react-router';

import {isShown} from '@/utils/is-shown';
import {entryKey} from '@/utils/page-scroller';

import type {SectionPlace, sectionPlace} from './section-place';

type Left = {place: SectionPlace; focus: string};

const leftEntries = new Map<string, Left>();

const linkTo = (href: string) => `[href="${href}"]`;

function selectorOf(link: Element) {
  const area = link.closest('section, nav, header, footer, article')!;
  return `${area.id ? `#${area.id}` : area.localName} ${linkTo(link.getAttribute('href')!)}`;
}

export function rememberPlaces(
  router: AnyRouter,
  page: HTMLElement,
  place: ReturnType<typeof sectionPlace>,
  contents: string,
) {
  let entry: string | undefined;
  let nextFocus = '';

  const rememberLink = ({target}: MouseEvent) => {
    const link = target instanceof Element ? target.closest('a[href]') : null;
    if (link) nextFocus = selectorOf(link);
  };
  const focus = (selector: string) => {
    const found = [...page.querySelectorAll<HTMLElement>(selector)];
    if (found.length === 0) return;
    const fold = page.querySelector<HTMLElement>(`nav[aria-label="${contents}"] button`);
    (found.find(isShown) ?? fold)?.focus({preventScroll: true});
  };

  const stops = [
    router.subscribe('onBeforeLoad', ({fromLocation}) => {
      if (!fromLocation) return;
      leftEntries.set(entryKey(fromLocation), {place: place.current(), focus: nextFocus});
    }),
    router.subscribe('onRendered', ({fromLocation, toLocation}) => {
      place.accept();
      const {hash} = toLocation;
      const isSame = entryKey(toLocation) === entry;
      const isChosenAgain = isSame && nextFocus.endsWith(linkTo(`#${hash}`));
      if (isSame && !isChosenAgain) return;
      entry = entryKey(toLocation);
      const left = isChosenAgain ? undefined : leftEntries.get(entry);
      const focused = left ? left.focus : hash && `#${CSS.escape(hash)}`;
      nextFocus = focused;
      // Chrome: going back to an address with a hash scrolls to its section and focuses it, just after this event.
      requestAnimationFrame(() => {
        if (left) place.returnTo(left.place);
        else if (fromLocation) place.openSection(hash);
        if (focused) focus(focused);
      });
    }),
  ];
  page.addEventListener('click', rememberLink, {capture: true});
  return () => {
    for (const stop of stops) stop();
    page.removeEventListener('click', rememberLink, {capture: true});
  };
}
