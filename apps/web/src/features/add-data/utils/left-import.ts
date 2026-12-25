import {
  ACCOUNT_QUESTION_TITLE,
  FOUND_TITLE,
  type ImportStep,
} from '@/features/file-import/components/use-file-import';

const STATES: Partial<Record<ImportStep['kind'], string>> = {
  reading: 'Reading…',
  importing: 'Importing…',
  proposing: 'Working out the columns…',
  found: FOUND_TITLE,
  question: ACCOUNT_QUESTION_TITLE,
  preview: 'Check the columns',
};

const stateOf = (step: ImportStep) =>
  'failure' in step && step.failure && step.kind !== 'preview' && step.kind !== 'proposing'
    ? "Couldn't import"
    : STATES[step.kind];

export function leftImport(step: ImportStep) {
  const state = stateOf(step);
  if (state === undefined || !('files' in step) || step.files.length === 0) return null;
  const [first] = step.files;
  return {files: step.files.length === 1 ? first.name : `${step.files.length} files`, state};
}
