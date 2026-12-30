import {holdPlace, sharedScrollersHold} from '@/utils/hold-place';
import {pageScroller} from '@/utils/page-scroller';

export type SectionPlace = {section: string; top: number};

const topOf = (element: Element) => element.getBoundingClientRect().top;

function readingEdge(scroller: HTMLElement | null) {
  const padding = getComputedStyle(scroller ?? document.documentElement).scrollPaddingTop;
  return (scroller ? topOf(scroller) : 0) + (parseFloat(padding) || 0);
}

export function sectionPlace(content: HTMLElement) {
  const scroller = pageScroller();
  const target = scroller ?? window;
  const measure = (): SectionPlace => {
    const edge = readingEdge(scroller);
    const all = [...content.querySelectorAll('section')];
    const read = all.find((section) => section.getBoundingClientRect().bottom > edge) ?? all[0]!;
    return {section: read.id, top: topOf(read)};
  };
  let last = measure();
  const accept = () => {
    last = measure();
  };
  target.addEventListener('scroll', accept, {passive: true});
  const sizes = new ResizeObserver(accept);
  for (const part of [content, ...content.querySelectorAll('section')]) sizes.observe(part);
  const stopHolding = scroller && sharedScrollersHold() ? undefined : holdPlace(scroller, content);
  return {
    current: () => last,
    accept,
    returnTo: ({section, top}: SectionPlace) => {
      const element = document.getElementById(section);
      if (element) target.scrollBy(0, topOf(element) - top);
      accept();
    },
    openSection: (id: string) => {
      document.getElementById(id)?.scrollIntoView();
      accept();
    },
    stop: () => {
      target.removeEventListener('scroll', accept);
      sizes.disconnect();
      stopHolding?.();
    },
  };
}
