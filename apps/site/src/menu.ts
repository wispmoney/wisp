const menu = document.querySelector<HTMLElement>('#site-menu')!;
const button = document.querySelector<HTMLButtonElement>('[popovertarget="site-menu"]')!;

menu.addEventListener('beforetoggle', ({newState}) => {
  button.ariaLabel = newState === 'open' ? 'Close menu' : 'Menu';
});

function closeOnceLeft({relatedTarget: next}: FocusEvent) {
  if (next instanceof Node && next !== button && !menu.contains(next)) menu.hidePopover();
}
menu.addEventListener('focusout', closeOnceLeft);
button.addEventListener('focusout', closeOnceLeft);
for (const link of menu.querySelectorAll('a'))
  link.addEventListener('click', () => menu.hidePopover());
