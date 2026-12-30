import {createContext, useContext, useLayoutEffect, useMemo, useRef} from 'react';

type PlaceActions = {opener: () => HTMLElement | null; close: () => void};
export type DetailsPlace = PlaceActions & {panel: HTMLElement | null};

export const PlaceContext = createContext<DetailsPlace | null>(null);
export const SetPlaceContext = createContext<(place: DetailsPlace | null) => void>(() => undefined);

export const useShownDetailsPlace = () => useContext(PlaceContext);

export function useDetailsPlace({panel, opener, close}: DetailsPlace) {
  const setPlace = useContext(SetPlaceContext);
  const latest = useRef<PlaceActions>({opener, close});
  useLayoutEffect(() => {
    latest.current = {opener, close};
  });
  const actions = useMemo(
    () => ({opener: () => latest.current.opener(), close: () => latest.current.close()}),
    [],
  );
  useLayoutEffect(() => {
    setPlace({panel, ...actions});
    return () => setPlace(null);
  }, [setPlace, panel, actions]);
}
