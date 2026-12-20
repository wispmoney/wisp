import {
  BANK_IMPORT_DROP_LIMITS,
  BANK_IMPORT_ERROR_CODES,
  BANK_IMPORT_NOTHING_IMPORTED,
  type BankImportAccountQuestion,
  type BankImportError,
  type BankImportErrorCode,
  type BankImportRefusalCopy,
  bankImportRefusalCopy,
} from '@wisp/contracts';

import {layoutBank} from './supported-files';

const {MAX_FILE_BYTES, MAX_FILES_PER_DROP, MAX_DROP_BYTES} = BANK_IMPORT_DROP_LIMITS;

const MAPPER_SENDS = 'It sends the column names and a masked sample of rows to the AI.';

export const MAPPER_COPY: BankImportRefusalCopy = {
  title: bankImportRefusalCopy({code: 'layout_unknown', file: null}).title,
  description: `Wisp can work out which column is which. ${MAPPER_SENDS}`,
};

export const LAYOUT_DISCARDED_COPY: BankImportRefusalCopy = {
  title: "Wisp didn't import anything",
  description: "This layout isn't supported yet.",
};

const timeFormat = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

function retryWhen(retryAt: string | undefined, now = new Date()) {
  const at = retryAt ? new Date(retryAt) : null;
  return !at
    ? 'tomorrow'
    : `${at.toDateString() === now.toDateString() ? 'today' : 'tomorrow'} at ${timeFormat.format(at)}`;
}

const RETRYABLE_CODES: readonly BankImportErrorCode[] = ['account_busy', 'import_busy'];

export type ImportFailure =
  | {
      kind: 'refused';
      code: BankImportErrorCode;
      title: string;
      description: string;
      retry: boolean;
      mapFile: number | null;
    }
  | {kind: 'question'; code: BankImportErrorCode; questions: BankImportAccountQuestion[]}
  | {kind: 'failed'; error: unknown; toasted: boolean};

// Nginx: refuses an upload over client_max_body_size with its own 413 page.
export function toBankImportError(status: number, body: unknown): BankImportError | null {
  if (
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    typeof body.code === 'string' &&
    (BANK_IMPORT_ERROR_CODES as readonly string[]).includes(body.code)
  )
    return body as BankImportError;
  return status === 413 ? {statusCode: 413, message: '', code: 'drop_too_large', file: null} : null;
}

export function refuseBySize(files: readonly Pick<File, 'size'>[]): BankImportError | null {
  const refusal = (code: BankImportErrorCode, file: number | null): BankImportError => ({
    statusCode: code === 'too_many_files' ? 422 : 413,
    message: '',
    code,
    file,
  });
  if (files.length > MAX_FILES_PER_DROP) return refusal('too_many_files', null);
  const large = files.findIndex((file) => file.size > MAX_FILE_BYTES);
  if (large !== -1) return refusal('file_too_large', large + 1);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  return total > MAX_DROP_BYTES ? refusal('drop_too_large', null) : null;
}

function refusalCopy(refusal: BankImportError, mappable: boolean): BankImportRefusalCopy {
  if (mappable && refusal.code === 'layout_unknown') return MAPPER_COPY;
  const copy = bankImportRefusalCopy(refusal, layoutBank(refusal.layout));
  if (mappable && refusal.code === 'layout_not_recognized')
    return {
      ...copy,
      description: `${copy.description} Wisp can also work out which column is which. ${MAPPER_SENDS}`,
    };
  if (refusal.code === 'mapper_limit_reached')
    return {
      ...copy,
      description: `${copy.description} You can try again ${retryWhen(refusal.retryAt)}.`,
    };
  return copy;
}

export function describeRefusal(
  refusal: BankImportError,
  fileNames: readonly string[],
  {mapper = false}: {mapper?: boolean} = {},
): Exclude<ImportFailure, {kind: 'failed'}> {
  if (refusal.accountQuestions && refusal.accountQuestions.length > 0) {
    return {kind: 'question', code: refusal.code, questions: refusal.accountQuestions};
  }
  const mappable =
    mapper &&
    refusal.file !== null &&
    (
      [
        'layout_unknown',
        'layout_not_recognized',
        'layout_proposal_expired',
        'mapper_unavailable',
      ] as const
    ).some((code) => code === refusal.code);
  const copy = refusalCopy(refusal, mappable);
  const fileName =
    refusal.file !== null && fileNames.length > 1 ? fileNames[refusal.file - 1] : undefined;
  return {
    kind: 'refused',
    code: refusal.code,
    title: copy.title,
    description: `${fileName ? `${fileName}: ` : ''}${copy.description} ${BANK_IMPORT_NOTHING_IMPORTED}`,
    retry: RETRYABLE_CODES.includes(refusal.code),
    mapFile: mappable ? refusal.file : null,
  };
}

export function accountQuestionKey(question: Pick<BankImportAccountQuestion, 'bank' | 'currency'>) {
  return `${question.bank}:${question.currency}`;
}
