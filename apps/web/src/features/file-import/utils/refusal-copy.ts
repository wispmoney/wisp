import {
  BANK_IMPORT_DROP_LIMITS,
  BANK_IMPORT_ERROR_CODES,
  BANK_IMPORT_NOTHING_IMPORTED,
  type BankImportAccountQuestion,
  type BankImportError,
  type BankImportErrorCode,
  type BankImportLayoutErrorCode,
  type ErrorCopy,
  bankImportRefusalCopy,
} from '@wisp/contracts';

import {describeFailure, rateLimitDescription} from '@/components/shared/load-failure';
import {HttpError, NetworkError, errorCode} from '@/utils/api';
import {momentLabel} from '@/utils/day-labels';

import {layoutBank} from './supported-files';

const {MAX_FILE_BYTES, MAX_FILES_PER_DROP, MAX_DROP_BYTES} = BANK_IMPORT_DROP_LIMITS;

const MAPPER_SENDS =
  'This sends the column names and a sample of rows, with letters and digits replaced, to an AI service.';

const MAPPER_COPY: ErrorCopy = {
  title: bankImportRefusalCopy({code: 'layout_unknown', file: null}).title,
  description: `Wisp can still work out the columns. ${MAPPER_SENDS}`,
};

const timeFormat = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

function retryWhen(retryAt: string | undefined, now = new Date()) {
  const at = retryAt ? new Date(retryAt) : null;
  return !at
    ? 'tomorrow'
    : `${at.toDateString() === now.toDateString() ? 'today' : 'tomorrow'} at ${timeFormat.format(at)}`;
}

const RETRYABLE_CODES: readonly RefusalCode[] = ['account_busy', 'import_busy'];
const ONLY_ABOUT_THIS_TRY: readonly RefusalCode[] = [
  ...RETRYABLE_CODES,
  'parse_timeout',
  'parse_failed',
];

const LOCAL_COPY = {
  file_empty: {
    title: 'This file is empty',
    description: "There's nothing in it to read. Download it again from your bank.",
  },
  no_transactions: {
    title: 'No transactions in this file',
    description: 'Download a period with transactions from your bank.',
  },
  folder_unread: {
    title: "Couldn't read that folder",
    description: 'Choose the files inside it instead.',
  },
  layout_discarded: {
    title: 'Nothing was imported',
    description: "This file's layout isn't supported yet.",
  },
} satisfies Record<string, ErrorCopy>;
type LocalCode = keyof typeof LOCAL_COPY;
export type RefusalCode = BankImportErrorCode | LocalCode;

type Refusal = Omit<BankImportError, 'code'> & {code: RefusalCode};

const isLocal = (code: RefusalCode): code is LocalCode => code in LOCAL_COPY;

const localRefusal = (code: LocalCode, file: number | null): Refusal => ({
  statusCode: 422,
  message: '',
  code,
  file,
});

export type ImportFailure =
  | {
      kind: 'refused';
      code: RefusalCode;
      file: number | null;
      title: string;
      description: string;
      retry: boolean;
      mapFile: number | null;
    }
  | {kind: 'question'; code: BankImportErrorCode; questions: BankImportAccountQuestion[]}
  | {kind: 'failed'; error: unknown; failedAt: number; toasted: boolean; mayHaveArrived?: boolean};

const isBankImportError = (body: unknown): body is BankImportError =>
  typeof body === 'object' &&
  body !== null &&
  'code' in body &&
  typeof body.code === 'string' &&
  (BANK_IMPORT_ERROR_CODES as readonly string[]).includes(body.code);

export const provesNothingSaved = (error: unknown) =>
  error instanceof HttpError &&
  isBankImportError(error.body) &&
  !ONLY_ABOUT_THIS_TRY.includes(error.body.code);

// Nginx: refuses an upload over client_max_body_size with its own 413 page.
export function toBankImportError(status: number, body: unknown): BankImportError | null {
  if (isBankImportError(body)) return body;
  return status === 413 ? {statusCode: 413, message: '', code: 'drop_too_large', file: null} : null;
}

export function refuseUnread(files: readonly Pick<File, 'size'>[]): Refusal | null {
  const refusal = (code: BankImportErrorCode, file: number | null): BankImportError => ({
    statusCode: code === 'too_many_files' ? 422 : 413,
    message: '',
    code,
    file,
  });
  if (files.length > MAX_FILES_PER_DROP) return refusal('too_many_files', null);
  const empty = files.findIndex((file) => file.size === 0);
  if (empty !== -1) return localRefusal('file_empty', empty + 1);
  const large = files.findIndex((file) => file.size > MAX_FILE_BYTES);
  if (large !== -1) return refusal('file_too_large', large + 1);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  return total > MAX_DROP_BYTES ? refusal('drop_too_large', null) : null;
}

function refusalCopy({code, ...refusal}: Refusal, mappable: boolean): ErrorCopy {
  if (isLocal(code)) return LOCAL_COPY[code];
  if (mappable && code === 'layout_unknown') return MAPPER_COPY;
  const copy = bankImportRefusalCopy({...refusal, code}, layoutBank(refusal.layout));
  if (mappable && code === 'layout_not_recognized')
    return {
      ...copy,
      description: `${copy.description} You can also work out the columns. ${MAPPER_SENDS}`,
    };
  if (code === 'mapper_limit_reached')
    return {
      ...copy,
      description: `${copy.description} You can try again ${retryWhen(refusal.retryAt)}.`,
    };
  return copy;
}

export function describeRefusal(
  refusal: Refusal,
  {mapper = false}: {mapper?: boolean} = {},
): Exclude<ImportFailure, {kind: 'failed'}> {
  if (refusal.accountQuestions && refusal.accountQuestions.length > 0 && !isLocal(refusal.code)) {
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
  return {
    kind: 'refused',
    code: refusal.code,
    file: refusal.file,
    ...copy,
    retry: RETRYABLE_CODES.includes(refusal.code),
    mapFile: mappable ? refusal.file : null,
  };
}

export function accountQuestionKey(question: Pick<BankImportAccountQuestion, 'bank' | 'currency'>) {
  return `${question.bank}:${question.currency}`;
}

export type ShownFailure = Exclude<ImportFailure, {kind: 'question'}>;

export const refuseHere = (code: LocalCode): ShownFailure => ({
  kind: 'refused',
  code,
  file: null,
  ...LOCAL_COPY[code],
  retry: false,
  mapFile: null,
});

function lostWords(
  {
    error,
    mayHaveArrived,
  }: Pick<Extract<ShownFailure, {kind: 'failed'}>, 'error' | 'mayHaveArrived'>,
  count: number,
  doing: 'reading' | 'importing',
) {
  const files = count === 1 ? 'this file' : 'these files';
  const title = `Couldn't import ${files}`;
  const {offline, code} = describeFailure(error);
  if (mayHaveArrived)
    return {
      title: 'The connection was lost',
      cause: 'The import may have gone through.',
      next: 'Try again to find out.',
      code,
    };
  if (offline)
    return {
      title: "You're offline",
      cause: '',
      next: 'Try again once this device is back online.',
      code,
    };
  const limit = rateLimitDescription(error);
  if (limit) return {title, cause: limit, next: '', code};
  return {
    title,
    cause:
      error instanceof NetworkError
        ? 'The connection was lost.'
        : `Something went wrong while ${doing} ${files}.`,
    next: 'Try again in a moment.',
    code,
  };
}

function outcomeOf(failure: ShownFailure, count: number, kept: 'files' | 'names' | null) {
  if (failure.kind === 'refused' && failure.code === 'layout_discarded') return '';
  const isOneOfSeveral = failure.kind === 'refused' && failure.file !== null && count > 1;
  if (isOneOfSeveral) {
    const none =
      count === 2 ? 'Neither file was imported.' : `None of the ${count} files was imported.`;
    if (kept !== null) return none;
    return `${none} You can import the other ${count === 2 ? 'one' : count - 1} without it.`;
  }
  const isKept = failure.kind === 'failed' || failure.retry;
  if (kept === 'names')
    return `${failure.kind === 'refused' ? `${BANK_IMPORT_NOTHING_IMPORTED} ` : ''}The account names are still here.`;
  if (kept === null || !isKept) return BANK_IMPORT_NOTHING_IMPORTED;
  return `${BANK_IMPORT_NOTHING_IMPORTED} ${count === 1 ? 'Your file is' : 'Your files are'} still chosen.`;
}

export function problemWords(
  failure: ShownFailure,
  names: readonly string[],
  kept: 'files' | 'names' | null,
) {
  const outcome = outcomeOf(failure, names.length, kept);
  const refused = failure.kind === 'refused' ? failure : null;
  const alone = names.length === 1 ? names[0] : undefined;
  const file = refused?.file ? names[refused.file - 1] : alone;
  const {title, cause, next, code} =
    failure.kind === 'refused'
      ? {title: failure.title, cause: failure.description, next: '', code: null}
      : lostWords(failure, names.length, kept === 'names' ? 'importing' : 'reading');
  return {
    title,
    file: file ?? null,
    count: names.length,
    text: [cause, outcome, next].filter(Boolean).join(' '),
    code,
  };
}

export const failureMark = (failure: ShownFailure, code: string | null) =>
  failure.kind === 'failed' && code !== null && `${code} · ${momentLabel(failure.failedAt)}`;

const CORRECTION_CODES: readonly BankImportLayoutErrorCode[] = [
  'preview_not_found',
  'preview_closed',
  'preview_unusable',
  'layout_unreadable',
];

export function correctionRefusal(error: HttpError) {
  if (isBankImportError(error.body)) {
    const {title, description} = refusalCopy(error.body, false);
    return `${title}. ${description}`;
  }
  return errorCode(error, CORRECTION_CODES) ? error.message : null;
}
