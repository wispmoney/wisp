import {type ReactNode, useState} from 'react';

import {type DetailsPlace, PlaceContext, SetPlaceContext} from '@/hooks/details-place-context';

export function DetailsPlaceProvider({children}: {children: ReactNode}) {
  const [place, setPlace] = useState<DetailsPlace | null>(null);
  return (
    <SetPlaceContext value={setPlace}>
      <PlaceContext value={place}>{children}</PlaceContext>
    </SetPlaceContext>
  );
}
