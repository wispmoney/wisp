type Patience = {quietMs: number; longestMs: number};

export function whenDrawn(place: HTMLElement, {quietMs, longestMs}: Patience) {
  return new Promise<void>((resolve, reject) => {
    const isDrawn = () =>
      place.querySelector('[data-testid=spending]') && !place.querySelector('[aria-busy=true]');
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      watch.disconnect();
      clearTimeout(longest);
      clearTimeout(quiet);
    };
    const longest = setTimeout(() => {
      stop();
      reject(new Error('The preview was not drawn in time.'));
    }, longestMs);
    const watch = new MutationObserver(() => {
      clearTimeout(quiet);
      if (!isDrawn()) return;
      quiet = setTimeout(() => {
        stop();
        resolve();
      }, quietMs);
    });
    watch.observe(place, {childList: true, subtree: true, attributes: true});
  });
}
