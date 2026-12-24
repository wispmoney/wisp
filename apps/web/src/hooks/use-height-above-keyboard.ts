import {useSyncExternalStore} from 'react';

// Visual Viewport API: browser bars and rounding also shorten the visual viewport, by less than any keyboard does.
const KEYBOARD_MIN_HEIGHT = 100;

function subscribeToVisualViewport(onChange: () => void) {
  window.visualViewport?.addEventListener('resize', onChange);
  return () => window.visualViewport?.removeEventListener('resize', onChange);
}

export function useHeightAboveKeyboard() {
  return useSyncExternalStore(
    subscribeToVisualViewport,
    () => {
      const viewport = window.visualViewport;
      // Visual Viewport API: a pinch-zoomed page also has a short visual viewport; its height times its scale is the
      // room in layout pixels.
      const height = viewport ? viewport.height * viewport.scale : window.innerHeight;
      return window.innerHeight - height > KEYBOARD_MIN_HEIGHT ? Math.round(height) : null;
    },
    () => null,
  );
}
