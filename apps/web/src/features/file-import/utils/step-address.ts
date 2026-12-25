import type {ImportStep} from '../components/use-file-import';
import type {PickedBankId} from './picked-bank';

export const IMPORT_ADDRESS_STEPS = [
  'bank',
  'country',
  'file',
  'tell',
  'told',
  'check',
  'account',
  'columns',
  'importing',
  'summary',
  'duplicates',
  'remove',
] as const;

type ImportAddressStep = (typeof IMPORT_ADDRESS_STEPS)[number];
export type ImportAddress = {step: ImportAddressStep; bank?: string; import?: string};

const STEP_OF = {
  bank: 'bank',
  bankCountry: 'country',
  choose: 'file',
  tell: 'tell',
  told: 'told',
  reading: 'check',
  found: 'check',
  question: 'account',
  proposing: 'columns',
  preview: 'columns',
  importing: 'importing',
  summary: 'summary',
  review: 'duplicates',
  remove: 'remove',
} as const satisfies Record<Exclude<ImportStep['kind'], 'opening'>, ImportAddressStep>;

export function importAddress(step: ImportStep, bankId: PickedBankId): ImportAddress {
  if (step.kind === 'opening') return {step: step.to, import: step.importId};
  const to = STEP_OF[step.kind];
  if ('summary' in step) return {step: to, import: step.summary.id};
  return bankId && to !== 'bank' && to !== 'country' ? {step: to, bank: bankId} : {step: to};
}

export const addressKey = ({step = 'start', import: id}: {step?: string; import?: string}) =>
  id ? `${step}:${id}` : step;
