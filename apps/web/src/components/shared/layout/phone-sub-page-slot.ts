import {createContext, useContext} from 'react';

export const SlotContext = createContext<HTMLElement | null>(null);
export const SetSlotContext = createContext<(slot: HTMLElement | null) => void>(() => {});

export const usePhoneSubPageSlotRef = () => useContext(SetSlotContext);
