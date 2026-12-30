import type {KeyboardEvent} from 'react';

const STOPS = 'a[href], button[data-retry]';
const STEPS: Record<string, 1 | -1 | undefined> = {ArrowDown: 1, ArrowUp: -1};

const isCharacter = ({key, ctrlKey, metaKey, altKey}: KeyboardEvent) =>
  key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;

export function moveAmongRows(event: KeyboardEvent, results: HTMLElement | null) {
  const layer = (event.target as Element).closest('[data-layer]');
  const field = layer?.querySelector('input');
  if (!field || !results) return;
  const stops = [field, ...results.querySelectorAll<HTMLElement>(STOPS)];
  const at = stops.indexOf(event.target as HTMLElement);
  if (at < 0) return;
  const step = STEPS[event.key];
  if (step) {
    event.preventDefault();
    stops[Math.min(Math.max(at + step, 0), stops.length - 1)]?.focus();
  } else if (at > 0 && (isCharacter(event) || event.key === 'Backspace')) field.focus();
}
