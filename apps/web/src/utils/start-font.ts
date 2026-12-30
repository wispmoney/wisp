export const TITLE_FONT = 'Newsreader Variable';

export const hasFont = (family: string) => document.fonts.check(`1em "${family}"`);

export const startFont = (family: string) =>
  document.fonts.load(`1em "${family}"`).then(
    () => undefined,
    () => undefined,
  );

const within = (ms: number) => (work: Promise<unknown>) =>
  Promise.race([
    work.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, ms)),
  ]);

export const withinPageWait = within(300);

export const withinTitleWait = within(100);
