export const startFont = (family: string) =>
  document.fonts.load(`1em "${family}"`).then(
    () => undefined,
    () => undefined,
  );

const FONT_LIMIT_MS = 300;

export const beforeShowing = (work: Promise<unknown>) =>
  Promise.race([
    work.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, FONT_LIMIT_MS)),
  ]);
