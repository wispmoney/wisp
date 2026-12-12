import {createContext} from 'react';

/** The place between the dialog's header and its scroll area, null until it has rendered. */
export const PinnedSlotContext = createContext<HTMLElement | null>(null);
