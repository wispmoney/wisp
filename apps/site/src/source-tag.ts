function referringSite() {
  if (!document.referrer) return null;
  const {origin, hostname} = new URL(document.referrer);
  return origin === location.origin ? null : hostname;
}

const arrived = new URLSearchParams(location.search);
const tag = {ref: arrived.get('ref'), referrer: arrived.get('referrer') ?? referringSite()};

for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]:not([href^="#"])')) {
  if (link.origin !== location.origin && !('carriesSource' in link.dataset)) continue;
  const address = new URL(link.href);
  for (const [name, value] of Object.entries(tag)) if (value) address.searchParams.set(name, value);
  link.href = address.href;
}
