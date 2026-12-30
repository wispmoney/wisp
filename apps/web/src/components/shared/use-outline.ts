import {createContext, use} from 'react';

export const IsOutline = createContext(false);

export const useIsOutline = () => use(IsOutline);
