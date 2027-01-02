const unplayed = new Set(document.querySelectorAll<HTMLElement>('[data-moment]'));

function isHalfSeenOrFillsWindow(moment: HTMLElement) {
  const {top, bottom, height} = moment.getBoundingClientRect();
  const seen = Math.min(bottom, innerHeight) - Math.max(top, 0);
  return seen >= Math.min(height / 2, innerHeight);
}

function playSeen() {
  for (const moment of unplayed) {
    if (!isHalfSeenOrFillsWindow(moment)) continue;
    unplayed.delete(moment);
    moment.dataset.moment = 'playing';
  }
}

for (const moment of unplayed) moment.dataset.moment = 'pending';
playSeen();
addEventListener('scroll', playSeen, {passive: true});
addEventListener('resize', playSeen);
