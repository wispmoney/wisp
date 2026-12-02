import browserslist from 'browserslist';

const ESBUILD_NAMES: Record<string, string> = {
  chrome: 'chrome',
  edge: 'edge',
  firefox: 'firefox',
  safari: 'safari',
  ios_saf: 'ios',
};

/**
 * The build targets for the supported browsers, the `browserslist` list in package.json, as the oldest version of each
 * in the form Vite's `build.target` takes (`safari18`). Browserslist reads its versions from caniuse-lite, so a
 * dependency update moves them.
 */
export function browserTargets(): string[] {
  const oldest = new Map<string, number>();
  for (const entry of browserslist()) {
    const [name, versions] = entry.split(' ');
    const target = ESBUILD_NAMES[name];
    if (!target) throw new Error(`No build target for the supported browser ${entry}`);
    // A range such as Safari on iOS's `18.5-18.7` starts at its first version.
    const version = Number(versions.split('-')[0]);
    oldest.set(target, Math.min(version, oldest.get(target) ?? Infinity));
  }
  return [...oldest].map(([target, version]) => `${target}${version}`);
}
