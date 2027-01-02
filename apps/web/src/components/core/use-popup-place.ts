import {useCallback, useEffect, useState} from 'react';

import {hasKeyboard, useHeightInView} from '@/hooks/use-height-above-keyboard';
import {isWebKit} from '@/utils/is-webkit';

import {demoStripHeight} from './demo-strip-height';
import {POPUP_GAP, SCREEN_EDGE_GAP} from './popup';
import {
  type PopupParts,
  type PopupView,
  type Side,
  UNMEASURED,
  isTooLow,
  popupGeometry,
} from './popup-geometry';

export const KEEPS_SIDE = {side: 'none', align: 'shift', fallbackAxisSide: 'none'} as const;

const PARTS = ['header', 'footer', 'row', 'frame', 'list'] as const;

const keepSame = (current: PopupParts, next: PopupParts) =>
  PARTS.every((part) => current[part] === next[part]) ? current : next;

function viewAround(opener: Element): PopupView {
  const root = document.documentElement;
  const {top, bottom} = opener.getBoundingClientRect();
  const {offsetTop, height} = window.visualViewport!;
  // Safari: measures elements from the visible part of a panned page, other browsers from the page's own window.
  const panned = isWebKit() ? offsetTop : 0;
  const first = Math.max(offsetTop, demoStripHeight());
  return {
    windowHeight: root.clientHeight,
    visible: {top: first, height: offsetTop + height - first},
    hasKeyboard: hasKeyboard(),
    button: {top: top + panned, bottom: bottom + panned},
    highest: parseFloat(getComputedStyle(root).getPropertyValue('--spacing-popover-max')),
  };
}

type Placed = {target: Element | null; view: PopupView; side: Side};

function placeAt(target: Element, preferred: Side): Placed {
  const view = viewAround(target);
  return {target, view, side: popupGeometry(view, UNMEASURED, {preferred}).side};
}

export function usePopupPlace(open: boolean, opener: Element | null, preferred: Side) {
  const target = open && opener?.isConnected ? opener : null;
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [parts, setParts] = useState(UNMEASURED);
  if (target && target !== placed?.target) {
    setPlaced(placeAt(target, preferred));
    setParts(UNMEASURED);
  }
  if (!open && placed?.target) setPlaced({...placed, target: null});

  useEffect(() => {
    if (!target) return;
    const place = () => setPlaced(placeAt(target, preferred));
    const follow = () => setPlaced((current) => current && {...current, view: viewAround(target)});
    const viewport = window.visualViewport!;
    window.addEventListener('resize', place);
    viewport.addEventListener('resize', follow);
    viewport.addEventListener('scroll', follow);
    return () => {
      window.removeEventListener('resize', place);
      viewport.removeEventListener('resize', follow);
      viewport.removeEventListener('scroll', follow);
    };
  }, [target, preferred]);

  const onParts = useCallback(
    (measured: PopupParts) =>
      setParts((current) => {
        const opensOnList = current === UNMEASURED || current.list > 0;
        const next = {...measured, list: opensOnList ? Math.max(measured.list, current.list) : 0};
        return keepSame(current, next);
      }),
    [],
  );
  const geometry = placed && popupGeometry(placed.view, parts, {kept: placed.side});
  return {
    side: geometry?.side ?? preferred,
    whole: geometry?.whole ?? false,
    gap: geometry?.gap ?? POPUP_GAP,
    onParts,
  };
}

export function useSheetFit() {
  const height = useHeightInView();
  const [parts, setParts] = useState(UNMEASURED);
  const onParts = useCallback(
    (measured: PopupParts) => setParts((current) => keepSame(current, measured)),
    [],
  );
  return {whole: isTooLow(height - Math.max(SCREEN_EDGE_GAP, demoStripHeight()), parts), onParts};
}
