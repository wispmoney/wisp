const listeners = new Set<() => void>();

export const onSessionEnd = (listener: () => void) => void listeners.add(listener);

export function reportSessionEnd() {
  for (const listener of listeners) listener();
}
