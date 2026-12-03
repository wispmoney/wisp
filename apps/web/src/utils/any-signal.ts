/**
 * A signal that aborts as soon as any of `signals` does, with that signal's reason. `AbortSignal.any` arrived in Chrome
 * 116 and Safari 17.4, after Wisp's minimum browsers, so older ones combine the signals here.
 */
export function anySignal(signals: AbortSignal[]): AbortSignal {
  if ('any' in AbortSignal) return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true,
      signal: controller.signal,
    });
  }
  return controller.signal;
}
