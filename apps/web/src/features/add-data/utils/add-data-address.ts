import {z} from 'zod';

import {IMPORT_ADDRESS_STEPS, type ImportAddress} from '@/features/file-import/utils/step-address';

const OTHER_STEPS = ['find', 'connect', 'returned', 'history'] as const;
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
  question: z.int().min(2).optional().catch(undefined),
  result: z.enum(['connected', 'no_accounts', 'cancelled', 'error']).optional().catch(undefined),
});

export type AddDataSearch = z.infer<typeof addDataSearchSchema>;

export const isImportAddress = (search: AddDataSearch): search is AddDataSearch & ImportAddress =>
  (IMPORT_ADDRESS_STEPS as readonly unknown[]).includes(search.step);

const GIVES_WAY: readonly AddDataSearch['step'][] = [
  'tell',
  'told',
  'check',
  'account',
  'columns',
  'change',
  'importing',
  'duplicates',
  'remove',
  'returned',
];

export const givesWay = (step: AddDataSearch['step']) => GIVES_WAY.includes(step);

export const ADD_DATA_PATH = '/add-data';
export const PLAN_PATH = '/settings/plan';
