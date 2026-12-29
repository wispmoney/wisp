import type {
  BankImportAccountQuestion,
  BankImportErrorCode,
  BankImportLayoutProposal,
  BankImportNeverSentKind,
  BankImportPreview,
  BankImportSummary,
} from '@wisp/contracts';

import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';

import type {ColumnsDraft} from './columns-draft';
import type {DuplicateAnswers} from './duplicate-answers';
import type {PickedBankId} from './picked-bank';
import type {ImportFailure, ShownFailure} from './refusal-copy';

export const ACCOUNT_QUESTION_TITLE = 'Which account is this?';
export const FOUND_TITLE = 'Check before you import';
export const COLUMNS_TITLE = 'Check the columns';
export const CHANGE_COLUMNS_TITLE = 'Change columns';

export type Refused = Extract<ImportFailure, {kind: 'refused'}>;

type FoundStep = {
  kind: 'found';
  files: File[];
  accountChoices?: Record<string, string>;
  bankId: PickedBankId;
  importId: string;
  preview: BankImportPreview;
  names?: readonly string[];
  failure?: ShownFailure;
};
type QuestionStep = {
  kind: 'question';
  files: File[];
  code: BankImportErrorCode;
  questions: BankImportAccountQuestion[];
  answers?: Record<string, string>;
};

export type ColumnsStep = {
  kind: 'preview';
  files: File[];
  file: File;
  fileNumber: number;
  failure: Refused;
  proposal: BankImportLayoutProposal;
  accountLine: number | null;
  typed?: {bank?: string; otherBankName?: string; currency?: string};
};
export type ChangeColumnsStep = Omit<ColumnsStep, 'kind'> & {kind: 'change'; draft?: ColumnsDraft};

type ChooseStep = {
  kind: 'choose';
  files: File[];
  failure: ShownFailure | null;
  refused?: readonly string[];
  lost?: boolean;
};

type ReviewStep = {
  kind: 'review';
  summary: BankImportSummary;
  at: number;
  answers: DuplicateAnswers;
};

export type ReadingFrom = {answered?: QuestionStep | ColumnsStep; from?: ChooseStep};

export type ImportStep =
  | {kind: 'bank'}
  | ChooseStep
  | ({kind: 'reading'; files: File[]} & ReadingFrom)
  | FoundStep
  | {kind: 'importing'; files: File[]; found: FoundStep; fillsHome: boolean}
  | QuestionStep
  | {kind: 'proposing'; files: File[]; file: File; failure: Refused}
  | ColumnsStep
  | ChangeColumnsStep
  | {kind: 'summary'; summary: BankImportSummary; said?: string}
  | ReviewStep
  | {kind: 'remove'; summary: BankImportSummary}
  | {kind: 'listed'; summary: BankImportSummary}
  | {kind: 'neverSent'; summary: BankImportSummary; list: BankImportNeverSentKind}
  | {kind: 'tell'; back: ChooseStep}
  | {kind: 'told'}
  | {kind: 'opening'; to: OpenedAt; importId: string; question?: number; error?: unknown};

export type OpenedAt = 'summary' | 'duplicates' | 'remove' | 'rows' | 'not-added' | 'sync-removed';

export type LeftList = 'rows' | BankImportNeverSentKind;

export type ImportedStep = Extract<
  ImportStep,
  {kind: 'summary' | 'review' | 'remove' | 'listed' | 'neverSent' | 'opening'}
>;

export const isImported = (step: ImportStep): step is ImportedStep =>
  step.kind === 'opening' || 'summary' in step;

type ListStep = Extract<ImportStep, {kind: 'listed' | 'neverSent'}>;

export const isList = (step: ImportStep | null): step is ListStep =>
  step?.kind === 'listed' || step?.kind === 'neverSent';

export const listOf = (step: ImportStep | null, isListing: boolean): LeftList | null => {
  if (step?.kind === 'neverSent') return step.list;
  return isListing || step?.kind === 'listed' ? 'rows' : null;
};

export type RowsView = {typed: string; count: number; topRef: {current: number}};

export const newRowsView = (): RowsView => ({
  typed: '',
  count: ROWS_AT_ONCE,
  topRef: {current: 0},
});

export const BUSY: readonly ImportStep['kind'][] = ['reading', 'importing', 'proposing'];

export const buildingHome = (step: ImportStep, firstRun: boolean) =>
  firstRun && step.kind === 'importing' && step.fillsHome ? step : null;
