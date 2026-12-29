import type {BankImportNeverSentKind} from '@wisp/contracts';

import type {ImportStep} from '../components/use-file-import';
import type {PickedBankId} from './picked-bank';

export const IMPORT_ADDRESS_STEPS = [
  'bank',
  'file',
  'tell',
  'told',
  'check',
  'rows',
  'account',
  'columns',
  'change',
  'importing',
  'summary',
  'duplicates',
  'remove',
  'not-added',
  'sync-removed',
] as const;

type ImportAddressStep = (typeof IMPORT_ADDRESS_STEPS)[number];
export type ImportAddress = {
  step: ImportAddressStep;
  bank?: string;
  import?: string;
  question?: number;
};

const STEP_OF = {
  bank: 'bank',
  choose: 'file',
  tell: 'tell',
  told: 'told',
  reading: 'file',
  found: 'check',
  question: 'account',
  proposing: 'columns',
  preview: 'columns',
  change: 'change',
  importing: 'importing',
  summary: 'summary',
  listed: 'rows',
  review: 'duplicates',
  remove: 'remove',
} as const satisfies Record<
  Exclude<ImportStep['kind'], 'opening' | 'neverSent'>,
  ImportAddressStep
>;

export const NEVER_SENT_STEP = {
  not_in_bank: 'not-added',
  removed_by_sync: 'sync-removed',
} as const satisfies Record<BankImportNeverSentKind, ImportAddressStep>;

export function importAddress(step: ImportStep, bankId: PickedBankId): ImportAddress {
  if (step.kind === 'opening')
    return {step: step.to, import: step.importId, question: step.question};
  if (step.kind === 'neverSent') return {step: NEVER_SENT_STEP[step.list], import: step.summary.id};
  const to = STEP_OF[(step.kind === 'reading' && step.answered ? step.answered : step).kind];
  if (step.kind === 'review')
    return {step: to, import: step.summary.id, question: step.at > 1 ? step.at : undefined};
  if ('summary' in step) return {step: to, import: step.summary.id};
  return bankId && to !== 'bank' ? {step: to, bank: bankId} : {step: to};
}

type Address = {step?: string; bank?: string; import?: string; question?: number};

export const addressKey = ({step = 'start', bank, import: id, question}: Address) =>
  [step, id ?? bank, question].filter(Boolean).join(':');
