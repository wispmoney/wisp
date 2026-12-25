import {pageScroller} from '@/utils/page-scroller';

export type SectionPlace = {section: string; top: number};

const topOf = (element: Element) => element.getBoundingClientRect().top;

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

export function holdPlace(page: HTMLElement, content: Element) {
  page.style.setProperty('overflow-anchor', 'none');
  const scroller = pageScroller();
  const target = scroller ?? window;
  const offsetOf = (element: Element) => topOf(element) - topOf(content);
  const measure = () => {
    const element = firstInView(content, readingEdge(scroller));
    const section = element.closest('section') ?? content.querySelector('section')!;
    return {
      element,
      top: topOf(element),
      offset: offsetOf(element),
      section: {section: section.id, top: topOf(section)},
    };
  };
  let held = measure();
  const moveTo = (element: Element, top: number) => {
    target.scrollBy(0, topOf(element) - top);
    held = measure();
  };
  const correct = () => {
    const {element, top, offset} = held;
    if (element.isConnected && Math.abs(offsetOf(element) - offset) > 0.5) moveTo(element, top);
    else held = measure();
  };
  const observer = new ResizeObserver(correct);
  for (const part of [content, ...content.querySelectorAll('section')]) observer.observe(part);
  target.addEventListener('scroll', correct, {passive: true});

  return {
    current: (): SectionPlace => held.section,
    accept: () => {
      held = measure();
    },
    returnTo: ({section, top}: SectionPlace) => {
      const element = document.getElementById(section);
      if (element) moveTo(element, top);
    },
    openSection: (id: string) => {
      document.getElementById(id)?.scrollIntoView();
      held = measure();
    },
    stop: () => {
      observer.disconnect();
      target.removeEventListener('scroll', correct);
    },
  };
}
