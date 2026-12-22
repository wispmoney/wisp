import {createContext} from 'react';

export type Slot = HTMLElement | null;

export const TopSlotContext = createContext<Slot>(null);

export const SetTopSlotContext = createContext<(slot: Slot) => void>(() => {});
