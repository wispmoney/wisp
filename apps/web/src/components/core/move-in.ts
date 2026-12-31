export type Way = 'on' | 'back';

const MOVES_IN: Record<Way, string> = {
  on: 'motion-safe:animate-in-from-right',
  back: 'motion-safe:animate-in-from-left',
};

export const movesIn = (way: Way | null) => way && MOVES_IN[way];

export function moveIn(part: HTMLElement, way: Way) {
  const move = MOVES_IN[way];
  for (const running of part.getAnimations()) running.cancel();
  part.classList.add(move);
  const stop = () => {
    part.classList.remove(move);
    part.removeEventListener('animationend', end);
    part.removeEventListener('animationcancel', cancelled);
  };
  const end = ({target}: AnimationEvent) => {
    if (target === part) stop();
  };
  const cancelled = ({target}: AnimationEvent) => {
    if (target === part && part.getAnimations().length === 0) stop();
  };
  part.addEventListener('animationend', end);
  part.addEventListener('animationcancel', cancelled);
  const isStill = part.getAnimations().length === 0;
  if (isStill) stop();
  return stop;
}
