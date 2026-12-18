import {
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {createPortal} from 'react-dom';

import {useHasPhoneFrame} from '@/hooks/use-has-phone-frame';

import {
  BottomSlotContext,
  SetBottomSlotContext,
  SetTopSlotContext,
  type Slot,
  TopSlotContext,
} from './phone-frame-slots';

export function PhoneFrameProvider({children}: {children: ReactNode}) {
  const [top, setTop] = useState<HTMLElement | null>(null);
  const [bottom, setBottom] = useState<HTMLElement | null>(null);
  return (
    <SetTopSlotContext.Provider value={setTop}>
      <SetBottomSlotContext.Provider value={setBottom}>
        <TopSlotContext.Provider value={top}>
          <BottomSlotContext.Provider value={bottom}>{children}</BottomSlotContext.Provider>
        </TopSlotContext.Provider>
      </SetBottomSlotContext.Provider>
    </SetTopSlotContext.Provider>
  );
}

const SHORT = window.matchMedia('(max-height: 30rem)');
const subscribeToShort = (onChange: () => void) => {
  SHORT.addEventListener('change', onChange);
  return () => SHORT.removeEventListener('change', onChange);
};

function Held({framed, slot, children}: {framed: boolean; slot: Slot; children: ReactNode}) {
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

export function PhoneFrameBottom({
  inFlow = false,
  children,
}: {
  inFlow?: boolean;
  children: ReactNode;
}) {
  const short = useSyncExternalStore(subscribeToShort, () => SHORT.matches);
  const framed = useHasPhoneFrame() && !short && !inFlow;
  return (
    <Held framed={framed} slot={useContext(BottomSlotContext)}>
      {children}
    </Held>
  );
}
