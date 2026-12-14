import {createContext} from 'react';

/** The places over and under the dialog's scroll area, null until they have rendered. */
export const PinnedSlotContext = createContext<{
  top: HTMLElement | null;
  bottom: HTMLElement | null;
}>({top: null, bottom: null});
