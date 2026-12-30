import {useRouter} from '@tanstack/react-router';
import {type MouseEvent, useRef, useState} from 'react';

import {type LeftDetails, useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';
import {detailsAt} from '@/utils/details-trail';
import {opensNewTab} from '@/utils/opens-new-tab';
import {scrollerOf} from '@/utils/scroller-of';

export const placeIn = (scroller: HTMLElement, control: HTMLElement) =>
  control.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

function placeOf(control: HTMLElement | null) {
  const scroller = control && scrollerOf(control);
  const href = control?.getAttribute('href');
  const name = control?.dataset.opens;
  if (!scroller || !(href ?? name)) return undefined;
  const selector = href ? `a[href='${CSS.escape(href)}']` : `[data-opens='${CSS.escape(name!)}']`;
  return {selector, top: placeIn(scroller, control), scrollTop: scroller.scrollTop};
}

export function useLeftDetails(ofContent?: () => Partial<LeftDetails>) {
  const router = useRouter();
  const keep = useKeepInEntry();
  const {leftDetails} = useShownEntry();
  const [folds, setFolds] = useState(leftDetails?.folds ?? []);
  const pressed = useRef<HTMLElement>(null);
  const left = (): LeftDetails => ({
    ...ofContent?.(),
    pressed: placeOf(pressed.current),
    folds,
  });
  const press = (event: MouseEvent) => {
    const control = (event.target as Element).closest<HTMLElement>('a, button');
    pressed.current = control;
    const href = control?.getAttribute('href');
    if (!href?.startsWith('/') || opensNewTab(event) || detailsAt(href)) return;
    if (control?.dataset.reportOpener) return void keep({state: {leftDetails: left()}});
    event.preventDefault();
    void keep({state: {leftDetails: left()}}).then(() => router.navigate({href}));
  };
  return {left, press, folds: {open: folds, onChange: setFolds}, before: leftDetails};
}
