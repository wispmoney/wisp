import type {ImportStep} from '../components/use-file-import';
import type {PickedBankId} from './picked-bank';

export const IMPORT_ADDRESS_STEPS = [
  'bank',
  'file',
  'tell',
  'told',
  'check',
  'account',
  'columns',
  'change',
  'importing',
  'summary',
  'duplicates',
  'remove',
] as const;

type ImportAddressStep = (typeof IMPORT_ADDRESS_STEPS)[number];
export type ImportAddress = {step: ImportAddressStep; bank?: string; import?: string};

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
  review: 'duplicates',
  remove: 'remove',
} as const satisfies Record<Exclude<ImportStep['kind'], 'opening'>, ImportAddressStep>;

export function importAddress(step: ImportStep, bankId: PickedBankId): ImportAddress {
  if (step.kind === 'opening') return {step: step.to, import: step.importId};
  const to = STEP_OF[(step.kind === 'reading' && step.answered ? step.answered : step).kind];
  if ('summary' in step) return {step: to, import: step.summary.id};
  return bankId && to !== 'bank' ? {step: to, bank: bankId} : {step: to};
}

type Address = {step?: string; bank?: string; import?: string};

export const addressKey = ({step = 'start', bank, import: id}: Address) =>
  [step, id ?? bank].filter(Boolean).join(':');
