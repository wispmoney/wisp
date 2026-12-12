/** About the category colours' chroma, so a bright brand doesn't outweigh them. */
const MAX_CHROMA = 0.13;

/** A logo's hue at the theme's one lightness for brands (`--data-brand-lightness`). `color` is `#rrggbb`. */
export function logoSliceColor(color: string) {
  const [red, green, blue] = [1, 3, 5]
    .map((start) => parseInt(color.slice(start, start + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  // sRGB to OKLab. Relative colours, `oklch(from …)`, would do it in CSS but are newer than the browsers Wisp supports.
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.min(MAX_CHROMA, Math.hypot(a, b));
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  // eslint-disable-next-line design/tokens -- the hue is the logo's own; the theme sets its lightness
  return `oklch(var(--data-brand-lightness) ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}
