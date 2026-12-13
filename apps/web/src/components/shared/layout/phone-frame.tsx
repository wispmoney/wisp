import {type ReactNode, useContext, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';

import {useHasPhoneFrame} from '@/hooks/use-has-phone-frame';

import {
  BottomSlotContext,
  SetBottomSlotContext,
  SetTopSlotContext,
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

/** On phones, holds a page's title row above what scrolls; wider, leaves it where it is. */
export function PhoneFrameTop({children}: {children: ReactNode}) {
  const slot = useContext(TopSlotContext);
  if (!useHasPhoneFrame()) return children;
  return (
    <>
      {/* Tells AppBodyLayout the title row has its own space above. */}
      <div data-framed-title='' hidden />
      {slot && createPortal(children, slot)}
    </>
  );
}

/**
 * On phones, holds a list's footer between what scrolls and the tab bar; wider, leaves it where it is. A phone held
 * sideways has no height to spare, so there too it scrolls with the list. `inFlow` leaves it with the list at any size.
 */
export function PhoneFrameBottom({
  inFlow = false,
  children,
}: {
  inFlow?: boolean;
  children: ReactNode;
}) {
  const slot = useContext(BottomSlotContext);
  const short = useSyncExternalStore(subscribeToShort, () => SHORT.matches);
  if (!useHasPhoneFrame() || short || inFlow) return children;
  return slot && createPortal(children, slot);
}
