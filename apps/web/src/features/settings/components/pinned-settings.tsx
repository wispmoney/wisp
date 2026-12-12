import {type ReactNode, useContext, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';

import {PinnedSlotContext} from './pinned-slot-context';

const SHORT_SCREEN = '(max-height: 30rem)';
const subscribe = (onChange: () => void) => {
  const query = matchMedia(SHORT_SCREEN);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/**
 * Holds a section's first rows still under the header while the rest scrolls, except on a screen too short to spare
 * the room. They sit outside the scroll area: on a fractional display scale, a browser rounds `sticky` rows to a
 * different pixel as the content scrolls, so they shake.
 */
export function PinnedSettings({children}: {children: ReactNode}) {
  const slot = useContext(PinnedSlotContext);
  const short = useSyncExternalStore(subscribe, () => matchMedia(SHORT_SCREEN).matches);
  if (short) return children;
  return slot && createPortal(children, slot);
}
