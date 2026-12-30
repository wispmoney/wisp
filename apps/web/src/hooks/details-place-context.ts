import {createContext} from 'react';

export type PlaceActions = {opener: () => HTMLElement | null; close: () => void};
export type DetailsPlace = PlaceActions & {panel: HTMLElement | null};

export const PlaceContext = createContext<DetailsPlace | null>(null);
export const SetPlaceContext = createContext<(place: DetailsPlace | null) => void>(() => undefined);
