const HEIGHT = '--spacing-demo-strip';

export const demoStripHeight = () =>
  parseFloat(document.documentElement.style.getPropertyValue(HEIGHT)) || 0;

export function tellsDemoStripHeight(strip: HTMLElement | null) {
  if (!strip) return;
  const {style} = document.documentElement;
  const tell = () => style.setProperty(HEIGHT, `${strip.offsetHeight}px`);
  tell();
  const sizes = new ResizeObserver(tell);
  sizes.observe(strip);
  return () => {
    sizes.disconnect();
    style.removeProperty(HEIGHT);
  };
}
