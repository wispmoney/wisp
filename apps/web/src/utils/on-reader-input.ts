const EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

export function onReaderInput(listener: (event: Event) => void) {
  const startedAt = performance.now();
  const onInput = (event: Event) => {
    if (event.timeStamp > startedAt) listener(event);
  };
  for (const event of EVENTS) window.addEventListener(event, onInput, {passive: true});
  return () => {
    for (const event of EVENTS) window.removeEventListener(event, onInput);
  };
}
