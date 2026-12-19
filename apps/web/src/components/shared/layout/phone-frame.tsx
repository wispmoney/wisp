import {
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {createPortal} from 'react-dom';

import {OfflineStatus} from '@/components/shared/offline-status';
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

/**
 * Renders `children` in place, or in the frame's `slot` while `framed`. They live in one element that moves between the
 * two, so a phone turned mid-task keeps an open sheet, typed text and focus.
 */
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

/** On phones, holds a page's title row above what scrolls; wider, leaves it where it is. */
export function PhoneFrameTop({children}: {children: ReactNode}) {
  const framed = useHasPhoneFrame();
  return (
    <>
      {/* Tells AppBodyLayout the title row has its own space above. */}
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

export function AppPhoneHeader() {
  return (
    <header
      data-testid='app-phone-header'
      className='group/header z-10 flex min-h-12 shrink-0 items-center border-b border-transparent bg-background transition-colors duration-200 [--page-inset:--spacing(4)] has-data-stuck:border-border has-data-sub-page-bar:border-border has-data-sub-page-bar:px-1 has-[[data-frame-slot]:empty]:not-has-[[role=status]]:hidden motion-reduce:transition-none md:hidden'
    >
      <div ref={useContext(SetTopSlotContext)} data-frame-slot='' className='contents' />
      <div className='ml-auto flex h-12 items-center self-start not-has-[[role=status]]:hidden group-not-has-data-sub-page-bar/header:pr-4 group-has-data-sub-page-bar/header:h-11 group-has-data-sub-page-bar/header:self-center'>
        <OfflineStatus />
      </div>
    </header>
  );
}

export function AppPhoneFooter() {
  return (
    <div
      ref={useContext(SetBottomSlotContext)}
      className='shrink-0 [--page-inset:--spacing(4)] md:hidden'
    />
  );
}
