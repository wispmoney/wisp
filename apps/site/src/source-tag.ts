import {arrivedFrom} from '@/utils/arrived-from';

const tag = Object.entries(arrivedFrom()).filter(([, value]) => value);

function carrySource(within: ParentNode) {
  for (const link of within.querySelectorAll<HTMLAnchorElement>('a[href]:not([href^="#"])')) {
    if (link.origin !== location.origin && !('carriesSource' in link.dataset)) continue;
    const address = new URL(link.href);
    for (const [name, value] of tag) address.searchParams.set(name, value!);
    link.href = address.href;
  }
}

if (tag.length > 0) {
  carrySource(document);
  new MutationObserver((changes) => {
    for (const {addedNodes} of changes)
      for (const node of addedNodes) if (node instanceof Element) carrySource(node);
  }).observe(document.body, {childList: true, subtree: true});
}
