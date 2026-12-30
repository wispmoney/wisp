import {MERCHANT_GROUP_ID_PATTERN, RECURRING_SERIES_KEY_PATTERN} from '@wisp/contracts';
import type {MouseEventHandler} from 'react';
import {z} from 'zod';

export type Search = Record<string, unknown>;

const uuid = z.uuid();
const isUuid = (id: string) => uuid.safeParse(id).success;
const matches = (pattern: string) => (id: string) => new RegExp(pattern).test(id);
export const ALL_RECURRING = 'all';

export type DetailsKind = 'transaction' | 'merchant' | 'recurring' | 'allRecurring' | 'account';

type OwnPage = {
  to: string;
  parameter: string;
  name: string;
  isId: (id: string) => boolean;
  alsoOn?: string;
  notWith?: string;
};

export const OWN_PAGES: Record<DetailsKind, OwnPage> = {
  transaction: {
    to: '/transactions',
    parameter: 'transactionId',
    name: 'Transactions',
    isId: isUuid,
  },
  merchant: {
    to: '/trends',
    parameter: 'merchant',
    name: 'Trends',
    isId: matches(MERCHANT_GROUP_ID_PATTERN),
    alsoOn: '/trends/categories/',
    notWith: 'view',
  },
  recurring: {
    to: '/upcoming',
    parameter: 'series',
    name: 'Upcoming',
    isId: matches(RECURRING_SERIES_KEY_PATTERN),
  },
  allRecurring: {
    to: '/upcoming',
    parameter: 'view',
    name: 'Upcoming',
    isId: (id) => id === ALL_RECURRING,
  },
  account: {to: '/accounts', parameter: 'accountId', name: 'Accounts', isId: isUuid},
};

type DetailsParameter = 'open' | 'transactionId' | 'merchant' | 'series' | 'accountId';

export type OpensDetails =
  | {onClick: MouseEventHandler<HTMLAnchorElement>}
  | {onClick?: undefined; search?: {[parameter in DetailsParameter]?: undefined} | true};

export type Details = {kind: DetailsKind; id: string};

export type DetailsTrail = {
  start?: {index: number; isOwnPage: boolean};
  first: {kind: DetailsKind; search: Search};
  below: string[];
  linked?: number;
  session?: string;
};

declare module '@tanstack/react-router' {
  interface HistoryState {
    details?: DetailsTrail;
  }
}

export const DETAILS_KINDS = Object.keys(OWN_PAGES) as DetailsKind[];

export const nameOfDetails = ({kind, id}: Details) => `${kind}.${id}`;

export function detailsNamed(name: unknown): Details | undefined {
  if (typeof name !== 'string') return undefined;
  const kind = DETAILS_KINDS.find((one) => name.startsWith(`${one}.`));
  const id = name.slice((kind?.length ?? 0) + 1);
  return kind && OWN_PAGES[kind].isId(id) ? {kind, id} : undefined;
}

export const detailsSearchSchema = z.object({
  open: z
    .string()
    .refine((name) => detailsNamed(name) !== undefined)
    .optional()
    .catch(undefined),
});

export const withoutSlash = (path: string) => path.replace(/(.)\/$/, '$1');

export const isOwnPage = (kind: DetailsKind, path: string) => {
  const {to, alsoOn} = OWN_PAGES[kind];
  return withoutSlash(path) === to || (alsoOn !== undefined && path.startsWith(alsoOn));
};

export function ownDetails(path: string, search: Search): Details | undefined {
  for (const kind of DETAILS_KINDS) {
    const {parameter, notWith} = OWN_PAGES[kind];
    const id = search[parameter];
    if (typeof id !== 'string' || !id || !isOwnPage(kind, path)) continue;
    if (!notWith || !search[notWith])
      return {kind, id: kind === 'allRecurring' ? ALL_RECURRING : id};
  }
  return undefined;
}

export const detailsIn = (path: string, search: Search) =>
  detailsNamed(search.open) ?? ownDetails(path, search);

export function shownDetails(matches: {pathname: string; search: Search}[]) {
  const page = matches[matches.length - 1];
  return page && detailsIn(page.pathname, page.search);
}

export const pageNameOfDetails = (search: Search) => {
  const details = detailsNamed(search.open);
  return details && OWN_PAGES[details.kind].name;
};

export const mayMove = (search: Search) =>
  'open' in search || 'payment' in search || ('view' in search && 'series' in search);
