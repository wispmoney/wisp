import {createContext} from 'react';

export type Slot = HTMLElement | null;

/** Where the phone frame holds what a page pins above and below its scrolling content. */
export const TopSlotContext = createContext<Slot>(null);
export const BottomSlotContext = createContext<Slot>(null);

export const SetTopSlotContext = createContext<(slot: Slot) => void>(() => {});
export const SetBottomSlotContext = createContext<(slot: Slot) => void>(() => {});
