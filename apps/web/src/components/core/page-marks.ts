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

const pressesOverLayer = new WeakSet<Event>();
const notePress = (event: Event) => void pressesOverLayer.add(event);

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

const pageFeet = new Set<HTMLElement>();
let footSizes: ResizeObserver | undefined;

function measureFeet() {
  const root = document.documentElement;
  const height = [...pageFeet].reduce((sum, foot) => sum + foot.offsetHeight, 0);
  root.toggleAttribute('data-page-foot', pageFeet.size > 0);
  root.style.setProperty('--page-foot', `${height}px`);
}

export function marksPageFoot(foot: HTMLElement | null) {
  if (!foot) return;
  footSizes ??= new ResizeObserver(measureFeet);
  pageFeet.add(foot);
  footSizes.observe(foot);
  measureFeet();
  return () => {
    pageFeet.delete(foot);
    footSizes?.unobserve(foot);
    measureFeet();
  };
}
