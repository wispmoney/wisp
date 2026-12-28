export type Way = 'on' | 'back';

const MOVES = 'motion-safe:animate-in motion-safe:duration-change motion-safe:fade-in';

const MOVES_IN: Record<Way, string> = {
  on: `${MOVES} motion-safe:slide-in-from-right-3`,
  back: `${MOVES} motion-safe:slide-in-from-left-3`,
};

export const movesIn = (way: Way | null) => way && MOVES_IN[way];

export function moveIn(part: HTMLElement, way: Way) {
  const classes = MOVES_IN[way].split(' ');
  part.classList.add(...classes);
  const stop = () => {
    part.classList.remove(...classes);
    part.removeEventListener('animationend', end);
  };
  const end = ({target}: AnimationEvent) => {
    if (target === part) stop();
  };
  part.addEventListener('animationend', end);
  return stop;
}
