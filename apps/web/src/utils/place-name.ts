const PLACES = [
  ['/accounts', 'Accounts'],
  ['/transactions', 'Transactions'],
  ['/trends', 'Trends'],
  ['/upcoming', 'Upcoming'],
  ['/settings', 'Settings'],
  ['/help', 'Help'],
  ['/privacy', 'Privacy notice'],
  ['/terms', 'Terms'],
  ['/stats', 'Stats'],
  ['/add-data', 'Add data'],
] as const;

export function placeName(href: string) {
  const {pathname} = new URL(href, window.location.origin);
  return PLACES.find(([path]) => pathname.startsWith(path))?.[1] ?? 'Home';
}

export const doneWords = (originName: string) =>
  originName === 'Home' ? 'Go to Home' : `Back to ${originName}`;
