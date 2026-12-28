import {useEffect, useState} from 'react';

type Lit = {date: string; id?: string};
export type LitBy = 'pointer' | 'focus';
type Lights = {last: LitBy} & Partial<Record<LitBy, Lit>>;

export function useLights() {
  const [{last, pointer, focus}, setLights] = useState<Lights>({last: 'pointer'});
  useEffect(() => {
    const onMove = () =>
      setLights((lights) => (lights.last === 'pointer' ? lights : {...lights, last: 'pointer'}));
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, []);
  return {
    lit: last === 'pointer' ? (pointer ?? focus) : (focus ?? pointer),
    light: (by: LitBy, next: Lit | undefined) =>
      setLights((lights) => ({
        ...lights,
        last: by === 'focus' && next ? 'focus' : lights.last,
        [by]: next,
      })),
    keepOnlyFocusedDay: () =>
      setLights((lights) => ({
        last: lights.last,
        focus: lights.focus?.id ? undefined : lights.focus,
      })),
  };
}
