import {readFileSync} from 'node:fs';

export const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

export type Theme = 'light' | 'dark';

function declarations(name: string, media?: string) {
  const found = new Map<string, string>();
  const stack: string[] = [];
  let text = '';
  for (const char of css) {
    if (char === '{') {
      stack.push(text.trim());
      text = '';
    } else if (char === '}') {
      stack.pop();
      text = '';
    } else if (char === ';') {
      const match = text.trim().match(/^(--[\w-]+\*?)\s*:\s*([\s\S]+)$/);
      const inMedia = stack.filter((block) => block.startsWith('@media'));
      const where = media
        ? inMedia.length === 1 && stack[stack.length - 2] === media
        : !inMedia.length;
      if (match && stack[stack.length - 1] === name && where) found.set(match[1], match[2].trim());
      text = '';
    } else {
      text += char;
    }
  }
  return found;
}

export const blocks = {
  theme: declarations('@theme'),
  root: declarations(':root'),
  dark: declarations('.dark'),
};

const WIDE = '@media (width >= 1000px)';
export const designBlocks = {
  values: declarations('@theme static'),
  wide: declarations(':root', WIDE),
  dark: declarations('.dark'),
  darkWide: declarations('.dark', WIDE),
};

export type Context = {theme: Theme; wide: boolean};

function designLookup(property: string, {theme, wide}: Context) {
  const layers = [
    wide && theme === 'dark' ? designBlocks.darkWide : undefined,
    theme === 'dark' ? designBlocks.dark : undefined,
    wide ? designBlocks.wide : undefined,
    designBlocks.values,
  ];
  for (const layer of layers) {
    const value = layer?.get(property);
    if (value !== undefined) return value;
  }
  throw new Error(`${property} is not a design value`);
}

const channelsOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const MIX = /^color-mix\(in srgb, var\(--([\w-]+)\) ([\d.]+)%, var\(--color-([\w-]+)\)\)$/;

/** `color-mix(in srgb, var(--a) n%, var(--color-b))` resolved as `#rrggbb`, with `var(--a)` given by `top`. */
export function mixed(value: string, context: Context, top: (name: string) => string): string {
  const mix = value.match(MIX);
  if (!mix) throw new Error(`"${value}" is not a colour this test reads`);
  const share = Number(mix[2]) / 100;
  const [above, below] = [top(mix[1]), designColour(mix[3], context)].map(channelsOf);
  return `#${above
    .map((channel, i) => Math.round(channel * share + below[i] * (1 - share)))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function designColour(name: string, context: Context): string {
  const value = designLookup(`--color-${name}`, context);
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  const reference = value.match(/^var\(--color-([\w-]+)\)$/);
  if (reference) return designColour(reference[1], context);
  return mixed(value, context, (variable) =>
    designColour(variable.replace(/^color-/, ''), context),
  );
}

/** The declarations of `@utility name` in index.css. */
export function utilityRule(name: string) {
  const body = css.match(new RegExp(`@utility ${name} \\{([^}]*)\\}`))?.[1];
  if (!body) throw new Error(`@utility ${name} not found`);
  return new Map(
    body
      .split(';')
      .map((line) => line.trim().match(/^([\w-]+):\s*(.+)$/))
      .filter((match) => match !== null)
      .map((match) => [match[1], match[2]]),
  );
}

export function lookup(property: string, theme: Theme) {
  return (
    (theme === 'dark' ? blocks.dark.get(property) : undefined) ??
    blocks.root.get(property) ??
    blocks.theme.get(property)
  );
}

export function resolve(property: string, theme: Theme, seen: string[] = []): string {
  const value = lookup(property, theme);
  if (value === undefined)
    throw new Error(`${property} is not defined (${[...seen, property].join(' → ')})`);
  const reference = value.match(/^var\((--[\w-]+)\)$/);
  if (reference) return resolve(reference[1], theme, [...seen, property]);
  if (!/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${property} is "${value}", not a #rrggbb colour`);
  return value.toUpperCase();
}

export const utility = (name: string, theme: Theme) => resolve(`--color-${name}`, theme);

/** A colour mixed with transparent (`color-mix(in srgb, var(--scale) N%, transparent)`): the scale it reads and how
 *  much of it shows. */
export function translucent(value: string | undefined) {
  const match = value?.match(/^color-mix\(in srgb, var\((--[\w-]+)\) ([\d.]+)%, transparent\)$/);
  return match ? {scale: match[1], alpha: Number(match[2]) / 100} : undefined;
}

/** A utility's colour and opacity: opaque for a plain colour, the mix's share for a translucent one. */
export function paint(name: string, theme: Theme): {color: string; alpha: number} {
  let property = `--color-${name}`;
  for (;;) {
    const value = lookup(property, theme);
    const mix = translucent(value);
    if (mix) return {color: resolve(mix.scale, theme), alpha: mix.alpha};
    const reference = value?.match(/^var\((--[\w-]+)\)$/);
    if (!reference) return {color: resolve(property, theme), alpha: 1};
    property = reference[1];
  }
}

/** A colour in OKLab, where the straight distance between two colours follows how different they look. */
export function oklab(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [l, m, s] = [
    0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
    0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
  ].map(Math.cbrt);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([lightness, a, b]: number[]) {
  const [l, m, s] = [
    lightness + 0.3963377774 * a + 0.2158037573 * b,
    lightness - 0.1055613458 * a - 0.0638541728 * b,
    lightness - 0.0894841775 * a - 1.291485548 * b,
  ].map((c) => c ** 3);
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
    .map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
    .map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** `color-mix(in oklab, top weight, below)`. */
export const mixOklab = (top: string, weight: number, below: string) =>
  fromOklab(oklab(top).map((v, i) => v * weight + oklab(below)[i] * (1 - weight)));
