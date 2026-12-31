import {readFileSync} from 'node:fs';

export const css = ['design-values.css', 'index.css']
  .map((file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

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

const WIDE = '@media (width >= 1000px)';
export const designBlocks = {
  values: declarations('@theme static'),
  wide: declarations(':root', WIDE),
  dark: declarations('.dark'),
  darkWide: declarations('.dark', WIDE),
};

export type Context = {theme: Theme; wide: boolean};

export function designLookup(property: string, {theme, wide}: Context) {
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
