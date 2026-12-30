import {type ReactNode, useContext, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {useHasPhoneFrame} from '@/hooks/use-has-phone-frame';

import {PHONE_HEADER} from './phone-frame-look';
import {SetTopSlotContext, type Slot, TopSlotContext} from './phone-frame-slots';

export function PhoneFrameProvider({children}: {children: ReactNode}) {
  const [top, setTop] = useState<HTMLElement | null>(null);
  return (
    <SetTopSlotContext.Provider value={setTop}>
      <TopSlotContext.Provider value={top}>{children}</TopSlotContext.Provider>
    </SetTopSlotContext.Provider>
  );
}

export function Held({framed, slot, children}: {framed: boolean; slot: Slot; children: ReactNode}) {
  const place = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'contents';
    return element;
  });
  useLayoutEffect(() => {
    const home = framed ? slot : place.current;
    if (!home || host.parentElement === home) return;
    const focused = host.querySelector<HTMLElement>(':focus');
    home.append(host);
    focused?.focus({preventScroll: true});
  }, [framed, slot, host]);
  useLayoutEffect(() => () => host.remove(), [host]);
  return (
    <>
      <div ref={place} className='contents' />
      {createPortal(children, host)}
    </>
  );
}

export function PhoneFrameTop({children}: {children: ReactNode}) {
  const framed = useHasPhoneFrame();
  return (
    <>
      {framed && <div data-framed-title='' hidden />}
      <Held framed={framed} slot={useContext(TopSlotContext)}>
        {children}
      </Held>
    </>
  );
}

export function AppPhoneHeader() {
  return (
    <header data-testid='app-phone-header' className={PHONE_HEADER}>
      <div ref={useContext(SetTopSlotContext)} data-frame-slot='' className='contents' />
    </header>
  );
}
