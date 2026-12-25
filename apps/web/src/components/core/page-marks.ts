import {useSyncExternalStore} from 'react';

function holds(onChange: (isHeld: boolean) => void) {
  let holders = 0;
  const change = (by: 1 | -1) => {
    holders += by;
    onChange(holders > 0);
  };
  return () => {
    change(1);
    return () => change(-1);
  };
}

export const marksSelecting = holds((isSelecting) =>
  document.documentElement.toggleAttribute('data-selecting', isSelecting),
);

let isLayerOpen = false;
const layerListeners = new Set<() => void>();

const lastOf = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].pop();

const OLDER_DIALOG = '[role="dialog"][data-state="open"]';

export const topmostOlderDialog = () => lastOf(OLDER_DIALOG);

export function olderDialogOver(layer: Element) {
  const dialog = lastOf(`${OLDER_DIALOG}, [role="listbox"][data-state="open"]`);
  const isOver = dialog && layer.compareDocumentPosition(dialog) & Node.DOCUMENT_POSITION_FOLLOWING;
  return isOver ? dialog : undefined;
}

const pressesOverLayer = new WeakSet<Event>();
let isPressForOlderDialog = false;
const notePress = (event: Event) => {
  const layer = lastOf('[data-layer]');
  isPressForOlderDialog = layer !== undefined && olderDialogOver(layer) !== undefined;
  if (!isPressForOlderDialog) pressesOverLayer.add(event);
};

export const wasPressForOlderDialog = () => isPressForOlderDialog;

export const wasPressedOverLayer = (press: Event) => pressesOverLayer.has(press);

export const marksLayerOpen = holds((isOpen) => {
  isLayerOpen = isOpen;
  if (isOpen) window.addEventListener('pointerdown', notePress, true);
  else window.removeEventListener('pointerdown', notePress, true);
  layerListeners.forEach((listener) => listener());
});

const followLayers = (listener: () => void) => {
  layerListeners.add(listener);
  return () => void layerListeners.delete(listener);
};

export const useLayerOpen = () => useSyncExternalStore(followLayers, () => isLayerOpen);
