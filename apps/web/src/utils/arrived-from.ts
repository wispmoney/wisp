import {SITE_URL} from './site-url';

const referringPage = () => (document.referrer ? new URL(document.referrer) : undefined);

export const cameFromSite = () => referringPage()?.origin === SITE_URL;

function referringSite() {
  const page = referringPage();
  return !page || page.origin === window.location.origin || cameFromSite()
    ? undefined
    : page.hostname;
}

export function arrivedFrom() {
  const search = new URLSearchParams(window.location.search);
  return {
    ref: search.get('ref') || undefined,
    referrer: search.get('referrer') || referringSite(),
  };
}
