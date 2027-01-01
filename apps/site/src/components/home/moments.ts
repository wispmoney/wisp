const unplayed = new Set(document.querySelectorAll<HTMLElement>('[data-moment]'));
let playing: HTMLElement | undefined;
let latestStart = 0;

async function play(moment: HTMLElement) {
  const thisStart = ++latestStart;
  if (playing) playing.dataset.moment = 'still';
  unplayed.delete(moment);
  playing = moment;
  moment.dataset.moment = 'still';
  moment.getBoundingClientRect();
  moment.dataset.moment = 'playing';
  const ends = moment.getAnimations({subtree: true}).map(({finished}) => finished);
  await Promise.allSettled(ends);
  if (thisStart !== latestStart) return;
  moment.dataset.moment = 'still';
  playing = undefined;
  playNext();
}

function isHalfSeenOrFillsWindow(moment: HTMLElement) {
  const {top, bottom, height} = moment.getBoundingClientRect();
  const seen = Math.min(bottom, innerHeight) - Math.max(top, 0);
  return seen >= Math.min(height / 2, innerHeight);
}

function playNext() {
  if (playing) return;
  const next = [...unplayed].find(isHalfSeenOrFillsWindow);
  if (next) void play(next);
}

for (const moment of unplayed) {
  const replay = moment.querySelector<HTMLElement>('[data-replay]')!;
  replay.hidden = false;
  replay.addEventListener('click', () => void play(moment));
  moment.dataset.moment = 'pending';
}
playNext();
addEventListener('scroll', playNext, {passive: true});
addEventListener('resize', playNext);
