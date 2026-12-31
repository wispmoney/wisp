import {arrivedFrom} from '@/utils/arrived-from';

const tag = Object.entries(arrivedFrom());

for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]:not([href^="#"])')) {
  if (link.origin !== location.origin && !('carriesSource' in link.dataset)) continue;
  const address = new URL(link.href);
  for (const [name, value] of tag) if (value) address.searchParams.set(name, value);
  link.href = address.href;
}
