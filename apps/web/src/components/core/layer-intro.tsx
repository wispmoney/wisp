import {type ReactNode, useContext, useId, useLayoutEffect} from 'react';

import {cn} from '@/utils/cn';

import {IntroPlaceContext} from './layer-intro-place';

type LayerIntroProps = {children: ReactNode} & (
  {failure: ReactNode; room: ReactNode} | {failure?: undefined; room?: undefined}
);

export function LayerIntro({failure, room, children}: LayerIntroProps) {
  const place = useContext(IntroPlaceContext);
  if (!place) throw new Error('LayerIntro must be used inside a Layer');
  const {centred, describe} = place;
  const id = useId();
  useLayoutEffect(() => {
    describe(id);
    return () => describe(undefined);
  }, [id, describe]);
  return (
    <div
      data-layer-intro
      className={cn(
        'mb-2 grid grid-cols-1 font-text text-copy wrap-anywhere text-ink-soft *:col-start-1 *:row-start-1',
        centred ? 'text-center text-balance' : 'text-pretty',
      )}
    >
      <p id={id} className={cn(failure && 'opacity-0')}>
        {children}
      </p>
      {failure}
      {room}
    </div>
  );
}
