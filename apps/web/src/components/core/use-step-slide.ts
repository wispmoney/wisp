import {useEffect} from 'react';

const LEAST_WINDOW = 300;

const stepIn = (content: HTMLElement) => [...content.querySelectorAll('[data-step]')].pop() ?? null;

const slidDown = (sheet: HTMLElement) =>
  parseFloat(getComputedStyle(sheet).translate.split(' ')[1] ?? '0');

const isOnItsWay = (sheet: HTMLElement) =>
  sheet.matches('[data-starting-style], [data-ending-style]') ||
  sheet
    .getAnimations()
    .some((moving) => moving instanceof CSSTransition && moving.transitionProperty === 'transform');

function stopSlide(sheet: HTMLElement) {
  delete sheet.dataset.slides;
  sheet.style.height = '';
}

function slide(sheet: HTMLElement, from: number) {
  stopSlide(sheet);
  const to = sheet.offsetHeight;
  if (from === to || window.innerHeight < LEAST_WINDOW) return;
  const tallest = Math.max(from, to);
  if (from > to) sheet.style.height = `${from}px`;
  sheet.style.setProperty('--slides-from', `${tallest - from}px`);
  sheet.style.setProperty('--slides-to', `${tallest - to}px`);
  sheet.dataset.slides = '';
}

export function useStepSlide(content: HTMLElement, isSheet: boolean) {
  useEffect(() => {
    const sheet = isSheet && content.closest<HTMLElement>('[data-layer="sheet"]');
    if (!sheet) return;
    let step = stepIn(content);
    let height = sheet.offsetHeight;
    const sizes = new ResizeObserver(() => {
      height = sheet.offsetHeight;
    });
    sizes.observe(sheet);
    const steps = new MutationObserver(() => {
      const next = stepIn(content);
      const isOtherStep = step && next && step !== next;
      step = next;
      if (!isOtherStep) return;
      if (isOnItsWay(sheet)) stopSlide(sheet);
      else slide(sheet, 'slides' in sheet.dataset ? height - slidDown(sheet) : height);
    });
    steps.observe(content, {childList: true, subtree: true});
    const end = ({target}: AnimationEvent) => {
      if (target === sheet) stopSlide(sheet);
    };
    sheet.addEventListener('animationend', end);
    return () => {
      sizes.disconnect();
      steps.disconnect();
      sheet.removeEventListener('animationend', end);
      stopSlide(sheet);
    };
  }, [content, isSheet]);
}
