import {type ParsedLocation, useRouter} from '@tanstack/react-router';
import {useCallback} from 'react';

import {validateSettingsSearch} from '@/hooks/use-settings-view';
import {isShown} from '@/utils/is-shown';
import {entryKey, pageScroller} from '@/utils/page-scroller';

type Left = {section: string; top: number; used: string | undefined};

const leftAt = new Map<string, Left>();

const topOf = (element: Element) => element.getBoundingClientRect().top;
const hasSettings = ({search}: ParsedLocation) =>
  validateSettingsSearch(search).settings !== undefined;

function readingEdge(scroller: HTMLElement | null) {
  const padding = getComputedStyle(scroller ?? document.documentElement).scrollPaddingTop;
  return (scroller ? topOf(scroller) : 0) + (parseFloat(padding) || 0);
}

function firstInView(content: Element, edge: number): Element {
  for (const child of content.children) {
    const {top, bottom, height} = child.getBoundingClientRect();
    if (height === 0 || bottom <= edge) continue;
    return top >= edge ? child : firstInView(child, edge);
  }
  return content;
}

const linkTo = (hash: string) => `[href="#${hash}"]`;

function selectorOf(target: EventTarget | null) {
  const used = target instanceof Element ? target.closest('a, button, section') : null;
  if (!used) return undefined;
  const section = used.closest('section');
  if (used === section) return `#${section.id}`;
  const link = used.matches('a') ? `[href="${used.getAttribute('href')}"]` : 'button';
  return section ? `#${section.id} ${link}` : link;
}

export function useKeptPlace() {
  const router = useRouter();
  return useCallback(
    (page: HTMLElement | null) => {
      const content = page?.querySelector('article');
      if (!page || !content) return;
      page.style.setProperty('overflow-anchor', 'none');
      const scroller = pageScroller();
      const target = scroller ?? window;
      const offsetOf = (element: Element) => topOf(element) - topOf(content);
      const look = () => {
        const element = firstInView(content, readingEdge(scroller));
        const section = element.closest('section') ?? content.querySelector('section')!;
        return {
          element,
          top: topOf(element),
          offset: offsetOf(element),
          section: {section: section.id, top: topOf(section)},
        };
      };
      let held = look();
      const move = (element: Element, top: number) => {
        // Safari: cuts a fraction of a pixel off a scroll, so tiny corrections would add up.
        target.scrollBy(0, Math.round(topOf(element) - top));
        held = look();
      };
      const keep = () => {
        const {element, top, offset} = held;
        if (element.isConnected && Math.abs(offsetOf(element) - offset) > 0.5) move(element, top);
        else held = look();
      };

      let used: string | undefined;
      const use = (event: Event) => {
        used = selectorOf(event.target);
      };
      const focus = (selector: string) => {
        const found = [...page.querySelectorAll<HTMLElement>(selector)];
        const fold = found.length > 0 ? page.querySelector('button') : null;
        (found.find(isShown) ?? fold)?.focus({preventScroll: true});
      };

      let entry: string | undefined;
      const stops = [
        router.subscribe('onBeforeLoad', ({fromLocation}) => {
          if (fromLocation) leftAt.set(entryKey(fromLocation), {...held.section, used});
        }),
        router.subscribe('onRendered', ({fromLocation, toLocation}) => {
          held = look();
          const isSame = entryKey(toLocation) === entry;
          const isChosenAgain = isSame && used === linkTo(toLocation.hash);
          if (isSame && !isChosenAgain) return;
          entry = entryKey(toLocation);
          const left = isChosenAgain ? undefined : leftAt.get(entry);
          const isSettings = hasSettings(toLocation) || (fromLocation && hasSettings(fromLocation));
          const next = left ? left.used : toLocation.hash && `#${CSS.escape(toLocation.hash)}`;
          if (!isSettings) used = next;
          // Chrome: going back to an address with a hash scrolls to its section and focuses it, just after this event.
          requestAnimationFrame(() => {
            const section = left && document.getElementById(left.section);
            if (section) move(section, left.top);
            if (next && !isSettings) focus(next);
          });
        }),
      ];
      const observer = new ResizeObserver(keep);
      for (const part of [content, ...content.querySelectorAll('section')]) observer.observe(part);
      target.addEventListener('scroll', keep, {passive: true});
      page.addEventListener('focusin', use);
      page.addEventListener('click', use, {capture: true});
      return () => {
        for (const stop of stops) stop();
        observer.disconnect();
        target.removeEventListener('scroll', keep);
        page.removeEventListener('focusin', use);
        page.removeEventListener('click', use, {capture: true});
      };
    },
    [router],
  );
}
