import {useLayoutEffect} from 'react';

// Base UI: a popup whose root first renders open gets no starting style, so it appears without moving.
export function ClosedFirst({onRendered}: {onRendered: (canOpen: true) => void}) {
  useLayoutEffect(() => onRendered(true), [onRendered]);
  return null;
}
