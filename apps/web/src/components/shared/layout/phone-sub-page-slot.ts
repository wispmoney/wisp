import {createContext, useContext} from 'react';

/** Where in the phone header a sub-page puts its way back and its title, once the header has rendered. */
export const SlotContext = createContext<HTMLElement | null>(null);
export const SetSlotContext = createContext<(slot: HTMLElement | null) => void>(() => {});

/** The ref the phone header puts on the place a sub-page fills. */
export const usePhoneSubPageSlotRef = () => useContext(SetSlotContext);
