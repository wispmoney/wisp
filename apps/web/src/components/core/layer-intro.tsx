import {type ReactNode, useContext, useId, useLayoutEffect} from 'react';

import {cn} from '@/utils/cn';

import {IntroPlaceContext} from './layer-intro-place';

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
      data-layer-intro
      className={cn(
        'mb-2 font-text text-copy wrap-anywhere text-ink-soft',
        centred ? 'text-center text-balance' : 'text-pretty',
      )}
    >
      {children}
    </p>
  );
}
