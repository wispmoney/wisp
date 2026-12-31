import {createContext} from 'react';

type IntroPlace = {centred: boolean; describe: (id: string | undefined) => void};

export const IntroPlaceContext = createContext<IntroPlace | null>(null);
