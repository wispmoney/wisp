import {
  ACCOUNT_QUESTION_TITLE,
  CHANGE_COLUMNS_TITLE,
  COLUMNS_TITLE,
  FOUND_TITLE,
  type ImportStep,
} from '@/features/file-import/components/use-file-import';
import {countLabel} from '@/utils/count-label';

const STATES: Partial<Record<ImportStep['kind'], string>> = {
  reading: 'Reading…',
  importing: 'Importing…',
  proposing: 'Working out the columns…',
  found: FOUND_TITLE,
  question: ACCOUNT_QUESTION_TITLE,
  preview: COLUMNS_TITLE,
  change: CHANGE_COLUMNS_TITLE,
};

const AFTER_A_REFUSAL: readonly ImportStep['kind'][] = ['proposing', 'preview', 'change'];

const stateOf = (step: ImportStep) =>
  'failure' in step && step.failure && !AFTER_A_REFUSAL.includes(step.kind)
    ? "Couldn't import"
    : STATES[step.kind];

function namesOf(step: ImportStep) {
  if (step.kind === 'choose' && step.refused) return step.refused;
  return 'files' in step ? step.files.map(({name}) => name) : [];
}

export function leftImport(step: ImportStep) {
  const state = stateOf(step);
  const names = namesOf(step);
  if (state === undefined || names.length === 0) return null;
  return {files: names.length === 1 ? names[0] : countLabel(names.length, 'file'), state};
}
