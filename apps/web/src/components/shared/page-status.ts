import {createContext, use, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';

import {isShown} from '@/utils/is-shown';

export function pageHeading() {
  const heading = [...document.querySelectorAll<HTMLElement>('h1')].find(isShown);
  heading?.setAttribute('tabindex', '-1');
  return heading;
}

export const focusPageHeading = () =>
  requestAnimationFrame(() => pageHeading()?.focus({preventScroll: true}));

export const WAITING_TITLE = {part: 'waiting', name: 'waiting-title'};

const QUIET = {text: '', isWaiting: false};

type LeftMessage = {copy: Node; height: number; hadFocus: boolean};

export function usePageStatus(name: string) {
  const [status, setStatus] = useState(QUIET);
  const waitingHeading = useRef<HTMLHeadingElement>(null);
  const leftMessage = useRef<LeftMessage>(null);
  const isOpen = useRef(false);
  useLayoutEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const actions = useMemo(() => {
    const sayAfterWaiting = (text: string) => {
      setStatus((now) => (now.isWaiting ? {text, isWaiting: false} : now));
      return () => setStatus((now) => (now.text === text ? QUIET : now));
    };
    return {
      waits: (text: string) => {
        setStatus({text, isWaiting: true});
        return () => setStatus((now) => (now.text === text ? {...now, text: ''} : now));
      },
      asks: sayAfterWaiting,
      showsContent: () => sayAfterWaiting(`${name} has loaded`),
      placeForFocus: () => waitingHeading.current ?? pageHeading(),
      waitingHeading,
      keepLeft: (message: LeftMessage) => {
        leftMessage.current = message;
        queueMicrotask(() => {
          if (leftMessage.current !== message) return;
          leftMessage.current = null;
          if (message.hadFocus && isOpen.current) pageHeading()?.focus({preventScroll: true});
        });
      },
      takeLeft: () => {
        const left = leftMessage.current;
        leftMessage.current = null;
        return left;
      },
    };
  }, [name]);
  return {text: status.text, actions};
}

export const PageStatus = createContext<ReturnType<typeof usePageStatus>['actions'] | null>(null);

export function usePageContent(isThere: boolean) {
  const page = use(PageStatus);
  useEffect(() => {
    if (isThere) page?.showsContent();
  }, [page, isThere]);
}

export function usePageWait(title: string) {
  const page = use(PageStatus)!;
  useEffect(() => page.waits(title), [page, title]);
  return page.waitingHeading;
}

export function usePageQuestion(title: string) {
  const page = use(PageStatus);
  useEffect(() => page?.asks(title), [page, title]);
  return page?.placeForFocus;
}
