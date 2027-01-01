const moments = document.querySelectorAll<HTMLElement>('[data-moment]');
const waiting = new Set<HTMLElement>();
let playing: HTMLElement | undefined;
let run = 0;

async function play(moment: HTMLElement) {
  const own = ++run;
  if (playing) playing.dataset.moment = 'still';
  waiting.delete(moment);
  onceSeen.unobserve(moment);
  playing = moment;
  moment.dataset.moment = 'still';
  moment.getBoundingClientRect();
  moment.dataset.moment = 'playing';
  const ends = moment.getAnimations({subtree: true}).map(({finished}) => finished);
  await Promise.allSettled(ends);
  if (own !== run) return;
  moment.dataset.moment = 'still';
  playing = undefined;
  playNext();
}

function playNext() {
  const [next] = waiting;
  if (next && !playing) void play(next);
}

const fillsHalf = ({intersectionRatio, intersectionRect, rootBounds}: IntersectionObserverEntry) =>
  intersectionRatio >= 0.5 || intersectionRect.height >= (rootBounds?.height ?? Infinity) / 2;

const onceSeen = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const moment = entry.target as HTMLElement;
      if (fillsHalf(entry)) waiting.add(moment);
      else waiting.delete(moment);
    }
    playNext();
  },
  {threshold: [0.1, 0.2, 0.3, 0.4, 0.5]},
);

for (const moment of moments) {
  const replay = moment.querySelector<HTMLElement>('[data-replay]')!;
  replay.hidden = false;
  replay.addEventListener('click', () => void play(moment));
  moment.dataset.moment = 'pending';
  onceSeen.observe(moment);
}
