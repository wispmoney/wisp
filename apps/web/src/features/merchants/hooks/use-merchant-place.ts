import {useRouter} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useLayoutEffect, useRef} from 'react';

import {useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';
import {onReaderInput} from '@/utils/on-reader-input';
import {opensNewTab} from '@/utils/opens-new-tab';
import {scrollerOf} from '@/utils/scroller-of';

import type {MerchantInterval} from '../utils/merchant-periods';

type MerchantPlace = {
  id: string;
  listed: number;
  interval: MerchantInterval;
  top: number;
  link: string;
};

declare module '@tanstack/react-router' {
  interface HistoryState {
    merchantPlace?: MerchantPlace;
  }
}

export function useMerchantPlace(id: string | undefined) {
  const {merchantPlace} = useShownEntry();
  return merchantPlace && merchantPlace.id === id ? merchantPlace : undefined;
}

export function useLeaveMerchant(
  place: Omit<MerchantPlace, 'top' | 'link'>,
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
    const scroller = scrollerOf(root.current);
    if (scroller) scroller.scrollTop = wanted.top;
    root.current
      .querySelector<HTMLElement>(`a[href='${CSS.escape(wanted.link)}']`)
      ?.focus({preventScroll: true});
  }, [isReady]);
  const leave = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')?.getAttribute('href');
    if (!link || opensNewTab(event)) return;
    event.preventDefault();
    const top = scrollerOf(root.current!)?.scrollTop ?? 0;
    void keep({state: {merchantPlace: {...place, top, link}}}).then(() =>
      router.navigate({href: link}),
    );
  };
  return {root, leave};
}
