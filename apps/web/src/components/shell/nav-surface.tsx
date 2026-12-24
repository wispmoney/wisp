const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);

function followCurrentTab(highlight: HTMLElement) {
  const nav = highlight.closest('nav')!;
  const fill = highlight.querySelector('span')!;
  let placedIn = '';
  const place = () => {
    placedIn = getComputedStyle(nav).gridTemplateColumns;
    const tabs = placedIn.split(' ').map(parseFloat);
    const current = [...nav.querySelectorAll('a')].findIndex((link) => link.ariaCurrent === 'page');
    const isOnTab = tabs[current] > 0;
    highlight.hidden = !isOnTab;
    if (!isOnTab) return;
    highlight.style.translate = `${sum(tabs.slice(0, current))}px`;
    fill.style.translate = `${tabs[current] - sum(tabs)}px`;
  };
  const placeAtOnce = () => {
    if (getComputedStyle(nav).gridTemplateColumns === placedIn) return;
    place();
    for (const slide of highlight.getAnimations({subtree: true})) slide.finish();
  };
  const pageChanges = new MutationObserver(place);
  const tabsResize = new ResizeObserver(placeAtOnce);
  place();
  pageChanges.observe(nav, {subtree: true, attributeFilter: ['aria-current']});
  for (const link of nav.querySelectorAll('a')) tabsResize.observe(link);
  return () => {
    pageChanges.disconnect();
    tabsResize.disconnect();
  };
}

export function NavSurface() {
  return (
    <span aria-hidden data-dock-surface='' className='dock-surface'>
      <span
        ref={followCurrentTab}
        hidden
        data-tab-highlight=''
        className='absolute inset-dock-inset overflow-hidden rounded-tab transition-[translate] duration-enter ease-settle forced-colors:invisible'
      >
        <span className='block h-full rounded-tab bg-tab-current transition-[translate] duration-enter ease-settle' />
      </span>
    </span>
  );
}
