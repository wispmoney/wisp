export const within = (limitMs: number, work: Promise<unknown>) =>
  Promise.race([
    work.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, limitMs)),
  ]);
