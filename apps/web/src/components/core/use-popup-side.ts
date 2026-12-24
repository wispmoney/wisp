import {useEffect, useState} from 'react';

import {POPUP_GAP, SCREEN_EDGE_GAP} from './popup';

type Side = 'top' | 'bottom';

const CLEARLY_MORE = 1.5;

export const KEEPS_SIDE = {side: 'none', align: 'shift', fallbackAxisSide: 'none'} as const;

function sideWithRoom(opener: Element, preferred: Side): Side {
  const {top, bottom} = opener.getBoundingClientRect();
  const root = document.documentElement;
  const taken = POPUP_GAP + SCREEN_EDGE_GAP;
  const room = {top: top - taken, bottom: root.clientHeight - bottom - taken};
  const highest = parseFloat(getComputedStyle(root).getPropertyValue('--spacing-popover-max'));
  const other = preferred === 'top' ? 'bottom' : 'top';
  const isTight = room[preferred] < highest;
  return isTight && room[other] > room[preferred] * CLEARLY_MORE ? other : preferred;
}

export function usePopupSide(open: boolean, opener: Element | null, preferred: Side) {
  const target = open && opener?.isConnected ? opener : null;
  const [placed, setPlaced] = useState({target: null as Element | null, side: preferred});
  if (open ? target && target !== placed.target : placed.target)
    setPlaced({target, side: target ? sideWithRoom(target, preferred) : placed.side});

  useEffect(() => {
    if (!target) return;
    const place = () => setPlaced({target, side: sideWithRoom(target, preferred)});
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [target, preferred]);
  return placed.side;
}
