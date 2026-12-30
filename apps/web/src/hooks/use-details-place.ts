import {useContext, useLayoutEffect, useMemo, useRef} from 'react';

import {
  type DetailsPlace,
  type PlaceActions,
  PlaceContext,
  SetPlaceContext,
} from './details-place-context';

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
