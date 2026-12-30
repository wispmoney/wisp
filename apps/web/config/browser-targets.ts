import browserslist from 'browserslist';

const ESBUILD_NAMES: Record<string, string> = {
  chrome: 'chrome',
  edge: 'edge',
  firefox: 'firefox',
  safari: 'safari',
  ios_saf: 'ios',
  and_chr: 'chrome',
  and_ff: 'firefox',
};

// Samsung Internet: version 22 runs Chromium 111.
const COVERED_BY_CHROME = new Set(['samsung']);

export function browserTargets(): string[] {
  const oldest = new Map<string, number>();
  for (const entry of browserslist(null, {path: import.meta.dirname})) {
    const [name = '', versions = ''] = entry.split(' ');
    if (COVERED_BY_CHROME.has(name)) continue;
    const target = ESBUILD_NAMES[name];
    if (!target) throw new Error(`No build target for the supported browser ${entry}`);
    // browserslist: names some versions as a range, such as `ios_saf 18.5-18.7`.
    const version = Number(versions.split('-')[0]);
    oldest.set(target, Math.min(version, oldest.get(target) ?? Infinity));
  }
  return [...oldest].map(([target, version]) => `${target}${version}`);
}
