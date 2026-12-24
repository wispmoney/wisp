import {useEffect, useState} from 'react';

import {POPUP_GAP, SCREEN_EDGE_GAP} from './popup';

type Side = 'top' | 'bottom';

const CLEARLY_MORE = 1.5;

export const KEEPS_SIDE = {side: 'none', align: 'shift', fallbackAxisSide: 'none'} as const;

type Place = {side: Side; room: number};

function roomAround(opener: Element) {
  const {top, bottom} = opener.getBoundingClientRect();
  const {offsetTop, height} = window.visualViewport!;
  const taken = POPUP_GAP + SCREEN_EDGE_GAP;
  return {top: top - offsetTop - taken, bottom: offsetTop + height - bottom - taken};
}

const highestPopup = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-popover-max'));

function placeWithRoom(opener: Element, preferred: Side): Place {
  const room = roomAround(opener);
  const highest = highestPopup();
  const other = preferred === 'top' ? 'bottom' : 'top';
  const isTight = room[preferred] < highest;
  const side = isTight && room[other] > room[preferred] * CLEARLY_MORE ? other : preferred;
  return {side, room: Math.min(room[side], highest)};
}

export function usePopupPlace(open: boolean, opener: Element | null, preferred: Side) {
  const target = open && opener?.isConnected ? opener : null;
  const [placed, setPlaced] = useState({target: null as Element | null, side: preferred, room: 0});
  if (open ? target && target !== placed.target : placed.target)
    setPlaced({...placed, target, ...(target && placeWithRoom(target, preferred))});

  useEffect(() => {
    if (!target) return;
    const place = () => setPlaced({target, ...placeWithRoom(target, preferred)});
    const measure = () =>
      setPlaced((current) => ({
        ...current,
        room: Math.min(roomAround(target)[current.side], highestPopup()),
      }));
    const viewport = window.visualViewport!;
    window.addEventListener('resize', place);
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('resize', place);
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, [target, preferred]);
  return placed;
}
