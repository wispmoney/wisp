import {z} from 'zod';

import {IMPORT_ADDRESS_STEPS, type ImportAddress} from '@/features/file-import/utils/step-address';

const OTHER_STEPS = ['find', 'connect', 'returned', 'unavailable', 'history'] as const;
const NAME_MAX = 200;

export const addDataSearchSchema = z.object({
  step: z
    .enum([...IMPORT_ADDRESS_STEPS, ...OTHER_STEPS])
    .optional()
    .catch(undefined),
  bank: z.string().min(1).max(NAME_MAX).optional().catch(undefined),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional()
    .catch(undefined),
  import: z.uuid().optional().catch(undefined),
  result: z.enum(['connected', 'no_accounts', 'cancelled', 'error']).optional().catch(undefined),
});

export type AddDataSearch = z.infer<typeof addDataSearchSchema>;

export const isImportAddress = (search: AddDataSearch): search is AddDataSearch & ImportAddress =>
  (IMPORT_ADDRESS_STEPS as readonly unknown[]).includes(search.step);

const ORDER: readonly AddDataSearch['step'][] = [
  undefined,
  'history',
  'unavailable',
  'find',
  'connect',
  'returned',
  ...IMPORT_ADDRESS_STEPS,
];

export const stepPlace = (entry: number, step: AddDataSearch['step']) =>
  entry * ORDER.length + ORDER.indexOf(step);

const GIVES_WAY: readonly AddDataSearch['step'][] = [
  'country',
  'tell',
  'told',
  'check',
  'account',
  'columns',
  'importing',
  'duplicates',
  'remove',
  'returned',
];

export const givesWay = (step: AddDataSearch['step']) => GIVES_WAY.includes(step);

const PLACES = [
  ['/accounts', 'Accounts'],
  ['/transactions', 'Transactions'],
  ['/trends', 'Trends'],
  ['/upcoming', 'Upcoming'],
] as const;

export function placeName(href: string) {
  const url = new URL(href, window.location.origin);
  if (url.searchParams.has('settings')) return 'Settings';
  return PLACES.find(([path]) => url.pathname.startsWith(path))?.[1] ?? 'Home';
}

export const ADD_DATA_PATH = '/add-data';
