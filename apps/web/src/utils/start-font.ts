export const startFont = (family: string) =>
  document.fonts.load(`1em "${family}"`).then(
    () => undefined,
    () => undefined,
  );

export const startFontWithin = (family: string, limitMs: number) =>
  Promise.race([
    startFont(family),
    new Promise<void>((resolve) => window.setTimeout(resolve, limitMs)),
  ]);
