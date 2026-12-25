export const startFont = (family: string) =>
  document.fonts.load(`1em "${family}"`).then(
    () => undefined,
    () => undefined,
  );

const PAGE_WAIT_MS = 300;

export const withinPageWait = (work: Promise<unknown>) =>
  Promise.race([
    work.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, PAGE_WAIT_MS)),
  ]);
