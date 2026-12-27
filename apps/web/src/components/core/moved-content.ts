const listeners = new Set<() => void>();

export function onContentMoved(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const announceMovedContent = () => listeners.forEach((listener) => listener());
