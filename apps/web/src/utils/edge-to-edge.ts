// Android: paints the strip under its gesture bar itself, light even in dark mode, unless the page draws edge to edge
// (`viewport-fit=cover`). Held sideways, an installed app drawn edge to edge also runs under the camera cutout on the
// screen's side.
export function drawUnderAndroidGestureBar() {
  if (!/Android/.test(navigator.userAgent)) return;
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!viewport) return;
  const content = viewport.content;
  // Android: in split screen a sideways phone can give an app a tall pane.
  const apply = () => {
    const upright = screen.orientation.type.startsWith('portrait');
    viewport.content = upright ? `${content}, viewport-fit=cover` : content;
  };
  apply();
  screen.orientation.addEventListener('change', apply);
}
