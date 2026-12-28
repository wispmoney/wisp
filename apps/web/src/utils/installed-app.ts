export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone === true
  );
}

export type BrowserIdentity = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;

// iPadOS: reports a Mac user agent.
export function isAppleMobile({userAgent, maxTouchPoints}: BrowserIdentity = navigator) {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export const SAFARI = /like Gecko\) Version\/(\d+)\.(\d+)\S* (?:Mobile\/\S+ )?Safari\/[\d.]+$/;

export function iosVersion(browser: BrowserIdentity = navigator): number | null {
  if (!isAppleMobile(browser)) return null;
  const {userAgent} = browser;
  const match = /OS (\d+)[_.](\d+)/.exec(userAgent) ?? SAFARI.exec(userAgent);
  return match ? Number(match[1]) * 100 + Number(match[2]) : null;
}

// Chrome: beforeinstallprompt's `prompt` opens its install dialog, once per event.
export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
};

let installPrompt: InstallPromptEvent | null = null;
let installedHere = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

// Chrome: fires beforeinstallprompt early, once per page.
export function keepInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installedHere = true;
    changed();
  });
}

export function subscribeInstallPrompt(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getInstallPrompt = () => installPrompt;
export const getInstalledHere = () => installedHere;

export async function promptInstall() {
  const event = installPrompt;
  if (!event) return;
  installPrompt = null;
  changed();
  await event.prompt();
  if ((await event.userChoice).outcome !== 'accepted') return;
  installedHere = true;
  changed();
}
