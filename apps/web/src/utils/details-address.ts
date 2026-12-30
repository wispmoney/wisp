import type {HistoryState} from '@tanstack/react-router';
import {z} from 'zod';

type Search = Record<string, unknown>;

const OWN_PAGES = {
  transaction: {to: '/transactions', parameter: 'transactionId', name: 'Transactions'},
} as const;

export type DetailsKind = keyof typeof OWN_PAGES;
export type Details = {kind: DetailsKind; id: string};

type FirstDetails = {kind: DetailsKind; search: Search};

export type DetailsTrail = {
  start?: {index: number; isOwnPage: boolean};
  first: FirstDetails;
  below: string[];
};

declare module '@tanstack/react-router' {
  interface HistoryState {
    details?: DetailsTrail;
  }
}

const KINDS = Object.keys(OWN_PAGES) as DetailsKind[];

export const nameOfDetails = ({kind, id}: Details) => `${kind}.${id}`;

function detailsNamed(name: unknown): Details | undefined {
  if (typeof name !== 'string') return undefined;
  const kind = KINDS.find((one) => name.startsWith(`${one}.`));
  const id = kind && z.uuid().safeParse(name.slice(kind.length + 1)).data;
  return kind && id ? {kind, id} : undefined;
}

export const detailsSearchSchema = z.object({
  open: z
    .string()
    .refine((name) => detailsNamed(name) !== undefined)
    .optional()
    .catch(undefined),
});

const withoutSlash = (path: string) => path.replace(/(.)\/$/, '$1');

const ownKind = (path: string) => KINDS.find((kind) => OWN_PAGES[kind].to === withoutSlash(path));

function ownDetails(path: string, search: Search): Details | undefined {
  const kind = ownKind(path);
  const id = kind && search[OWN_PAGES[kind].parameter];
  return kind && typeof id === 'string' && id ? {kind, id} : undefined;
}

export const detailsIn = (path: string, search: Search) =>
  detailsNamed(search.open) ?? ownDetails(path, search);

export function detailsAt(href: string) {
  const {pathname, searchParams} = new URL(href, location.origin);
  return detailsIn(pathname, Object.fromEntries(searchParams));
}

export const pageNameOfDetails = (search: Search) => {
  const details = detailsNamed(search.open);
  return details && OWN_PAGES[details.kind].name;
};

export function withoutDetails<S extends Search>(path: string, search: S): S {
  const kind = ownKind(path);
  return {...search, open: undefined, ...(kind && {[OWN_PAGES[kind].parameter]: undefined})};
}

export function placeForDetails(
  {pathname, search, state}: {pathname: string; search: Search; state: HistoryState},
  isWide: boolean,
): {to: string; search: Search; keepsState: boolean} | undefined {
  const open = detailsNamed(search.open);
  if (!open) return undefined;
  const {details} = state;
  if (!details) {
    const {to, parameter} = OWN_PAGES[open.kind];
    return {to, search: {[parameter]: open.id}, keepsState: false};
  }
  const {first} = details;
  const {to} = OWN_PAGES[first.kind];
  if (!isWide || withoutSlash(pathname) === to) return undefined;
  const isFirst = nameOfDetails(open) === nameOfDetails(ownDetails(to, first.search) ?? open);
  return {to, search: {...first.search, open: isFirst ? undefined : search.open}, keepsState: true};
}

export const usedByPerson = ({first}: DetailsTrail): DetailsTrail => ({first, below: []});
