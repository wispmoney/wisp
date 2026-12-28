import {createContext, use} from 'react';

export type OutlineLook = 'still' | 'sweep';

export const Look = createContext<OutlineLook | undefined>(undefined);

export const useIsOutline = () => use(Look) !== undefined;
