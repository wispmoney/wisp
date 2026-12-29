import {createContext, use} from 'react';

export const InTooltip = createContext(false);

export const useInTooltip = () => use(InTooltip);
