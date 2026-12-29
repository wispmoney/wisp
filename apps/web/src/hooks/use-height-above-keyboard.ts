import {useSyncExternalStore} from 'react';

// Visual Viewport API: browser bars and rounding also shorten the visual viewport, by less than any keyboard does.
const KEYBOARD_MIN_HEIGHT = 100;

function subscribeToVisualViewport(onChange: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener('resize', onChange);
  viewport?.addEventListener('scroll', onChange);
  return () => {
    viewport?.removeEventListener('resize', onChange);
    viewport?.removeEventListener('scroll', onChange);
  };
}

function heightAboveKeyboard() {
  const viewport = window.visualViewport;
  // Visual Viewport API: a pinch-zoomed page also has a short visual viewport; its height times its scale is the
  // room in layout pixels.
  const height = viewport ? viewport.height * viewport.scale : window.innerHeight;
  return window.innerHeight - height > KEYBOARD_MIN_HEIGHT ? Math.round(height) : null;
}

const heightInView = () => heightAboveKeyboard() ?? window.innerHeight;

export const useHeightInView = () => useSyncExternalStore(subscribeToVisualViewport, heightInView);

export const hasKeyboard = () => heightAboveKeyboard() !== null;

export const useHeightAboveKeyboard = () =>
  useSyncExternalStore(subscribeToVisualViewport, heightAboveKeyboard, () => null);

export function spaceBelowView() {
  if (!window.visualViewport || heightAboveKeyboard() === null) return null;
  const {offsetTop, height} = window.visualViewport;
  return Math.max(0, Math.round(window.innerHeight - offsetTop - height));
}

export const useSpaceBelowView = () =>
  useSyncExternalStore(subscribeToVisualViewport, spaceBelowView, () => null);
