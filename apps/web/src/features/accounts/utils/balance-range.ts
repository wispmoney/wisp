export const BALANCE_RANGES = ['3m', '1y', 'all'] as const;
export type BalanceRange = (typeof BALANCE_RANGES)[number];

export const NOTE =
  'flex min-h-6 flex-wrap items-center gap-x-1 text-body-small text-muted-foreground';
export const longest = (texts: string[]) =>
  texts.reduce((widest, text) => (text.length > widest.length ? text : widest), '');
