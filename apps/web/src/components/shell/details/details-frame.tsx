import {
  type ReactNode,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

import {KeepsFolds} from '@/components/core/fold';
import {Layer, type LayerProps} from '@/components/core/layer';
import type {LeftDetails} from '@/hooks/use-shown-entry';
import type {Details} from '@/utils/details-address';
import {isShown} from '@/utils/is-shown';
import {onReaderInput} from '@/utils/on-reader-input';
import {untilMovedOn} from '@/utils/return-focus';
import {scrollerOf} from '@/utils/scroller-of';

import {placeIn, type useLeftDetails} from './use-left-details';

export type DetailsLayer = Pick<LayerProps, 'title' | 'onBack' | 'action' | 'footer' | 'children'>;
type Header = Omit<DetailsLayer, 'children'>;
export type ShowHeader = (header: Header | undefined) => void;

export type DetailsContentProps = {
  id: string;
  open: boolean;
  from: Details | undefined;
  slot: HTMLElement;
  headerRef: RefObject<ShowHeader | null>;
  onBack: (() => void) | undefined;
  onOpen: (target: Details, left: LeftDetails) => void;
  onMoved: (target: Details) => void;
  onGone: () => void;
  onClose: () => void;
};

export function HeadedLayer({
  headerRef,
  back,
  ...layer
}: Omit<LayerProps, 'field' | 'dragCloses'> & {
  headerRef: RefObject<ShowHeader | null>;
  back: () => void;
}) {
  const [header, setHeader] = useState<Header>();
  useImperativeHandle(headerRef, () => setHeader, []);
  return <Layer {...layer} {...header} dragCloses={header?.onBack === back} />;
}

export function DetailsSlot({onSlot}: {onSlot: (slot: HTMLElement | null) => void}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    onSlot(root.current);
    return () => onSlot(null);
  }, [onSlot]);
  return <div ref={root} />;
}

const isLoading = (slot: HTMLElement) =>
  !slot.querySelector('a, button') || slot.querySelector('[role=status][aria-label^=Loading]');

function nearestControl(slot: HTMLElement, scroller: HTMLElement, top: number) {
  const away = (control: HTMLElement) => Math.abs(placeIn(scroller, control) - top);
  return [...slot.querySelectorAll<HTMLElement>('a, button')]
    .filter(isShown)
    .sort((a, b) => away(a) - away(b))[0];
}

function useReturnToPressed(slot: HTMLElement, left: LeftDetails | undefined) {
  const [pressed] = useState(left?.pressed);
  useEffect(() => {
    if (!pressed) return;
    const scroller = scrollerOf(slot);
    const attempt = () => {
      if (!scroller) return false;
      const control = slot.querySelector<HTMLElement>(pressed.selector);
      if (control && isShown(control)) {
        scroller.scrollTop += placeIn(scroller, control) - pressed.top;
        control.focus({preventScroll: true});
        return true;
      }
      if (isLoading(slot)) return false;
      scroller.scrollTop = pressed.scrollTop;
      nearestControl(slot, scroller, pressed.top)?.focus({preventScroll: true});
      return true;
    };
    if (attempt()) return;
    const title = slot.closest('[data-layer]')?.querySelector('h2');
    const stopWaiting = untilMovedOn(attempt, {standIn: title, onStop: () => stopListening()});
    const stopListening = onReaderInput(stopWaiting);
    return stopWaiting;
  }, [slot, pressed]);
}

export function InDetailsSlot({
  slot,
  headerRef,
  header,
  kept,
  children,
}: {
  slot: HTMLElement;
  headerRef: RefObject<ShowHeader | null>;
  header: Header;
  kept: ReturnType<typeof useLeftDetails>;
  children: ReactNode;
}) {
  useLayoutEffect(() => headerRef.current?.(header));
  useLayoutEffect(() => {
    const show = headerRef.current;
    return () => show?.(undefined);
  }, [headerRef]);
  useReturnToPressed(slot, kept.before);
  return createPortal(
    <div role='presentation' onClickCapture={kept.press}>
      <KeepsFolds {...kept.folds}>{children}</KeepsFolds>
    </div>,
    slot,
  );
}
