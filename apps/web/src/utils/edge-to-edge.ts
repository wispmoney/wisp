/**
 * Android paints the strip under its gesture bar itself, light even in dark mode, unless the page draws edge to edge
 * (`viewport-fit=cover`); the tab bar and every bottom sheet then pad with `env(safe-area-inset-bottom)`. Only upright:
 * held sideways, an installed app drawn edge to edge also runs under the camera cutout on the screen's side. iPhones
 * fill the home-indicator strip with the page's own background already, so they keep the default.
 */
export function drawUnderAndroidGestureBar() {
  if (!/Android/.test(navigator.userAgent)) return;
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!viewport) return;
  const content = viewport.content;
  // The screen's orientation, not the window's shape: in split screen a sideways phone can give Wisp a tall pane.
  const apply = () => {
    const upright = screen.orientation.type.startsWith('portrait');
    viewport.content = upright ? `${content}, viewport-fit=cover` : content;
  };
  apply();
  screen.orientation.addEventListener('change', apply);
}
