import {useRouter} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useLayoutEffect, useRef} from 'react';

import {openingDetails} from '@/hooks/use-details';
import {useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';
import {onReaderInput} from '@/utils/on-reader-input';
import {opensNewTab} from '@/utils/opens-new-tab';
import {scrollerOf} from '@/utils/scroller-of';

import type {MerchantInterval} from '../utils/merchant-periods';

type MerchantPlace = {
  id: string;
  listed: number;
  interval: MerchantInterval;
  picked: string | null;
  pressed: {link: string; top: number; scrollTop: number};
};

declare module '@tanstack/react-router' {
  interface HistoryState {
    merchantPlace?: MerchantPlace;
  }
}

const placeIn = (scroller: HTMLElement, link: HTMLElement) =>
  link.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

function nearestLink(
  root: HTMLElement,
  scroller: HTMLElement,
  top: number,
): HTMLElement | undefined {
  const away = (link: HTMLElement) => Math.abs(placeIn(scroller, link) - top);
  return [...root.querySelectorAll<HTMLElement>('a')].sort((a, b) => away(a) - away(b))[0];
}

function returnTo(root: HTMLElement, {link, top, scrollTop}: MerchantPlace['pressed']) {
  const scroller = scrollerOf(root);
  if (!scroller) return;
  const pressed = root.querySelector<HTMLElement>(`a[href='${CSS.escape(link)}']`);
  scroller.scrollTop = pressed
    ? Math.round(scroller.scrollTop + placeIn(scroller, pressed) - top)
    : scrollTop;
  (pressed ?? nearestLink(root, scroller, top))?.focus({preventScroll: true});
}

export function useMerchantPlace(id: string | undefined) {
  const {merchantPlace} = useShownEntry();
  return merchantPlace && merchantPlace.id === id ? merchantPlace : undefined;
}

export function useLeaveMerchant(
  place: Omit<MerchantPlace, 'pressed'>,
  returned: MerchantPlace | undefined,
  isReady: boolean,
) {
  const router = useRouter();
  const keep = useKeepInEntry();
  const root = useRef<HTMLDivElement>(null);
  const waits = useRef(returned);
  useEffect(() => onReaderInput(() => (waits.current = undefined)), []);
  useLayoutEffect(() => {
    const wanted = waits.current;
    if (!wanted || !isReady || !root.current) return;
    waits.current = undefined;
    returnTo(root.current, wanted.pressed);
  }, [isReady]);
  const leave = (event: MouseEvent) => {
    const control = (event.target as Element).closest('a');
    const link = control?.getAttribute('href');
    const scroller = control && scrollerOf(control);
    if (!link || !scroller || opensNewTab(event)) return;
    event.preventDefault();
    const pressed = {link, top: placeIn(scroller, control), scrollTop: scroller.scrollTop};
    void keep({state: {merchantPlace: {...place, pressed}}}).then(() =>
      router.navigate(openingDetails(router, {href: link})),
    );
  };
  return {root, leave};
}
