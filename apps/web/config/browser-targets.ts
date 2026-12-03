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

/**
 * Supported browsers without a build target of their own. Samsung Internet 24 runs Chromium 117, above the Chrome
 * minimum, so the Chrome target covers it.
 */
const COVERED_BY_CHROME = new Set(['samsung']);

/**
 * The build targets for the supported browsers, the `browserslist` list in package.json, as the oldest version of each
 * in the form Vite's `build.target` takes (`safari17.4`).
 */
export function browserTargets(): string[] {
  const oldest = new Map<string, number>();
  for (const entry of browserslist()) {
    const [name, versions] = entry.split(' ');
    if (COVERED_BY_CHROME.has(name)) continue;
    const target = ESBUILD_NAMES[name];
    if (!target) throw new Error(`No build target for the supported browser ${entry}`);
    // A range such as Safari on iOS's `18.5-18.7` starts at its first version.
    const version = Number(versions.split('-')[0]);
    oldest.set(target, Math.min(version, oldest.get(target) ?? Infinity));
  }
  return [...oldest].map(([target, version]) => `${target}${version}`);
}
