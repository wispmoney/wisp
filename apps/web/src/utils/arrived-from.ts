function referringSite() {
  if (!document.referrer) return undefined;
  const {origin, hostname} = new URL(document.referrer);
  return origin === window.location.origin ? undefined : hostname;
}

export function arrivedFrom() {
  const search = new URLSearchParams(window.location.search);
  return {
    ref: search.get('ref') || undefined,
    referrer: search.get('referrer') || referringSite(),
  };
}
