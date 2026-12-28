import {type ReactNode, useContext, useId, useLayoutEffect} from 'react';

import {cn} from '@/utils/cn';

import {IntroPlaceContext} from './layer-intro-place';

/** What a form or step of a sheet does, under the sheet's title and read out with it. */
export function LayerIntro({children}: {children: ReactNode}) {
  const place = useContext(IntroPlaceContext);
  if (!place) throw new Error('LayerIntro must be used inside a Layer');
  const {centred, describe} = place;
  const id = useId();
  useLayoutEffect(() => {
    describe(id);
    return () => describe(undefined);
  }, [id, describe]);
  return (
    <p
      id={id}
      className={cn(
        'font-text text-copy text-balance wrap-anywhere text-ink-soft',
        centred && 'text-center',
      )}
    >
      {children}
    </p>
  );
}
