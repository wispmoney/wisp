import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankConnection,
  BankImportAccountQuestion,
  BankImportCorrectedLayoutProposal,
  BankImportDateFormat,
  BankImportErrorCode,
  BankImportLayoutProposal,
  BankImportNeverSentKind,
  BankImportPreview,
  BankImportSummary,
  ConfirmBankImportLayoutProposalRequest,
  CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {useCallback, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {
  bankConnectionsQueryOptions,
  readBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {realAccountName, realAccountNames} from '@/features/banking/utils/bank-account-name';
import {NO_SEARCH} from '@/features/banking/utils/bank-search';
import {hasNoData} from '@/features/banking/utils/first-fetch';
import {useAwaitedRead} from '@/hooks/use-awaited-read';
import {isInSetup, useCurrentAccount} from '@/hooks/use-current-account';
import {useSaveSetup} from '@/hooks/use-first-setup';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {withoutAccountNumbers} from '@/utils/account-numbers';
import {
  HttpError,
  NetworkError,
  SessionChangedError,
  errorCode,
  isReportedElsewhere,
  wasToasted,
} from '@/utils/api';
import {firstHomeOf, keepFirstHome} from '@/utils/first-home';
import {afterLanding} from '@/utils/page-changes';

import {useUpdateBankAccount} from '../api/use-bank-account-settings';
import {bankImportsQueryOptions} from '../api/use-bank-imports';
import {LostImportError, useImportFiles} from '../api/use-import-files';
import {useConfirmLayout, useCorrectLayout, useProposeLayout} from '../api/use-layout-proposals';
import {usePreviewFiles} from '../api/use-preview-files';
import {type ColumnsDraft, correctionOf, draftOf} from '../utils/columns-draft';
import type {DuplicateAnswers} from '../utils/duplicate-answers';
import {importedAccountIds, typedAlias} from '../utils/found-accounts';
import {summaryTitle} from '../utils/import-format';
import {neverSentCount} from '../utils/never-sent-rows';
import {type PickedBankId, isPickable, likelyPickerCountry} from '../utils/picked-bank';
import {
  type ImportFailure,
  type ShownFailure,
  describeRefusal,
  refuseHere,
  refuseUnread,
  toBankImportError,
} from '../utils/refusal-copy';
import {type ImportAddress, addressKey, importAddress} from '../utils/step-address';

type Refused = Extract<ImportFailure, {kind: 'refused'}>;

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

type ColumnsStep = {
  kind: 'preview';
  files: File[];
  file: number;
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
  | {kind: 'proposing'; files: File[]; file: number; failure: Refused}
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

type OpenedAt = 'summary' | 'duplicates' | 'remove' | 'rows' | 'not-added' | 'sync-removed';

export type LeftList = 'rows' | BankImportNeverSentKind;

type ImportedStep = Extract<
  ImportStep,
  {kind: 'summary' | 'review' | 'remove' | 'listed' | 'neverSent' | 'opening'}
>;

const isImported = (step: ImportStep): step is ImportedStep =>
  step.kind === 'opening' || 'summary' in step;

type ListStep = Extract<ImportStep, {kind: 'listed' | 'neverSent'}>;

const isList = (step: ImportStep | null): step is ListStep =>
  step?.kind === 'listed' || step?.kind === 'neverSent';

const listOf = (step: ImportStep | null, isListing: boolean): LeftList | null => {
  if (step?.kind === 'neverSent') return step.list;
  return isListing || step?.kind === 'listed' ? 'rows' : null;
};

export type ImportPlace = {
  show: (
    address: ImportAddress,
    options?: {replace?: boolean; returns?: boolean; staysPut?: boolean},
  ) => void;
  close: () => void;
  missing: () => void;
  isFirstRun: () => boolean;
};

export type RowsView = {typed: string; count: number; topRef: {current: number}};

const newRowsView = (): RowsView => ({
  typed: '',
  count: ROWS_AT_ONCE,
  topRef: {current: 0},
});

const START: ImportStep = {kind: 'bank'};
const FRESH: ImportStep = {kind: 'choose', files: [], failure: null};
const LOST: ImportStep = {...FRESH, lost: true};

export const BUSY: readonly ImportStep['kind'][] = ['reading', 'importing', 'proposing'];

const WAITING: readonly ImportStep['kind'][] = ['found', 'question', 'preview', 'change'];

const isUnsettled = (step: ImportStep) =>
  BUSY.includes(step.kind) ||
  WAITING.includes(step.kind) ||
  (step.kind === 'choose' && step.failure !== null && step.files.length > 0);

const isSameStep = (one: ImportStep, other: ImportStep) =>
  one.kind === other.kind && 'files' in one && 'files' in other && one.files === other.files;

export const ACCOUNT_QUESTION_TITLE = 'Which account is this?';
export const FOUND_TITLE = 'Check before you import';
export const COLUMNS_TITLE = 'Check the columns';
export const CHANGE_COLUMNS_TITLE = 'Change columns';
const IMPORT_FAILED_TITLE = "Couldn't import these files";

const NOTICE_IDS = {
  failed: 'bank-import-failed',
  question: 'bank-import-question',
  found: 'bank-import-found',
  columns: 'bank-import-columns',
};

function toFailure(error: unknown, options: {mapper: boolean; file?: number}): ImportFailure {
  if (error instanceof LostImportError)
    return {
      kind: 'failed',
      error: error.reason,
      toasted: false,
      mayHaveArrived: true,
    };
  if (error instanceof HttpError && !(error instanceof NetworkError)) {
    const refusal = toBankImportError(error.status, error.body);
    if (refusal)
      return describeRefusal(
        options.file === undefined ? refusal : {...refusal, file: options.file},
        options,
      );
  }
  return {
    kind: 'failed',
    error,
    toasted: error instanceof HttpError && error.toasted,
  };
}

const noticeTitle = (failure: ShownFailure) => {
  if (failure.kind === 'refused') return failure.title;
  return failure.mayHaveArrived ? 'The import may have gone through' : IMPORT_FAILED_TITLE;
};

const isReturn = (step: ImportStep) =>
  step.kind === 'choose' || (step.kind === 'found' && step.failure !== undefined);

const CHECK: readonly ImportStep['kind'][] = ['found', 'importing'];

export const buildingHome = (step: ImportStep, firstRun: boolean) =>
  firstRun && step.kind === 'importing' && step.fillsHome ? step : null;

const checkOf = ({
  files,
  file,
  failure,
  proposal,
  accountLine,
  typed,
}: ChangeColumnsStep | ColumnsStep): ColumnsStep => ({
  kind: 'preview',
  files,
  file,
  failure,
  proposal,
  accountLine,
  typed,
});
const KEPT: readonly ImportStep['kind'][] = ['choose', 'found', 'question', 'preview', 'change'];

export function useFileImport(place: ImportPlace) {
  const queryClient = useQueryClient();
  const [open, setOpenState] = useState(false);
  const [current, setCurrentState] = useState<ImportStep>(START);
  const currentRef = useRef<ImportStep>(START);
  const [imported, setImportedState] = useState<ImportedStep | null>(null);
  const importedRef = useRef<ImportedStep | null>(null);
  const [isListing, setIsListing] = useState(false);
  const isListingRef = useRef(false);
  const list = useCallback((next: boolean) => {
    isListingRef.current = next;
    setIsListing(next);
  }, []);
  const [leftList, setLeftList] = useState<LeftList | null>(null);
  const rowsViews = useRef(new Map<string, RowsView>());
  const rowsViewOf = useCallback((id: string) => {
    const view = rowsViews.current.get(id) ?? newRowsView();
    rowsViews.current.set(id, view);
    return view;
  }, []);
  const keepRowsView = useCallback(
    (id: string, changes: Partial<RowsView>) =>
      void rowsViews.current.set(id, {...rowsViewOf(id), ...changes}),
    [rowsViewOf],
  );
  const kept = useRef(new Map<string, ImportStep>());
  const reading = useRef(0);
  const openRef = useRef(false);
  const firstRunRef = useRef(false);
  const bankRef = useRef<PickedBankId>(null);
  const showsCurrent = useCallback(() => openRef.current && importedRef.current === null, []);
  // apps/web/docs/file-import.md, "File import screens": an answer counts only while the step it was asked from is current.
  const visit = useRef(0);
  const startAnswer = useCallback(() => {
    const asked = visit.current;
    return {counts: () => visit.current === asked};
  }, []);
  const putCurrent = useCallback((next: ImportStep) => {
    if (next !== currentRef.current) visit.current += 1;
    currentRef.current = next;
    setCurrentState(next);
  }, []);
  const putImported = useCallback((next: ImportedStep | null) => {
    importedRef.current = next;
    setImportedState(next);
  }, []);
  const advance = useCallback(
    (next: ImportStep) => {
      if (next.kind === 'choose' && next.files.length === 0) kept.current.clear();
      const address = importAddress(next, bankRef.current);
      if (KEPT.includes(next.kind)) kept.current.set(addressKey(address), next);
      const staysPut =
        CHECK.includes(currentRef.current.kind) &&
        CHECK.includes(next.kind) &&
        !buildingHome(next, firstRunRef.current);
      list(false);
      setLeftList(null);
      putCurrent(next);
      if (showsCurrent())
        place.show(address, {
          returns: isReturn(next),
          staysPut,
          ...(next.kind === 'change' && {replace: false}),
        });
    },
    [list, place, putCurrent, showsCurrent],
  );
  const keepTyped = useCallback(
    (next: Extract<ImportStep, {kind: 'found' | 'question' | 'preview' | 'change'}>) => {
      kept.current.set(addressKey(importAddress(next, bankRef.current)), next);
      putCurrent(next);
    },
    [putCurrent],
  );
  const setStep = useCallback(
    (next: ImportStep) => {
      if (!isImported(next)) {
        putImported(null);
        return advance(next);
      }
      const shown = importedRef.current;
      const goesOn = shown?.kind === 'review' && next.kind === 'review' && next.at > shown.at;
      putImported(next);
      setLeftList(null);
      if (openRef.current)
        place.show(importAddress(next, null), goesOn ? {replace: false} : undefined);
    },
    [advance, place, putImported],
  );
  const [firstRun, setFirstRunState] = useState(false);
  const [bankId, setBankIdState] = useState<PickedBankId>(null);
  const [bankSearch, setBankSearch] = useState(NO_SEARCH);
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const ownerId = currentAccount?.id;
  const [chosenCountry, setPickerCountry] = useState<string | null>(null);
  const pickerCountry = chosenCountry ?? likelyPickerCountry(currentAccount?.timeZone);
  const setBankId = useCallback((next: PickedBankId) => {
    bankRef.current = next;
    setBankIdState(next);
  }, []);
  const {importFiles} = useImportFiles();
  const {previewFiles} = usePreviewFiles();
  const {updateBankAccount} = useUpdateBankAccount({savesChange: false});
  const readConnections = useAwaitedRead(readBankConnections);
  const {proposeLayout} = useProposeLayout();
  const {correctLayout} = useCorrectLayout();
  const {confirmLayout} = useConfirmLayout();
  const {data: mapper = false} = useQuery({
    ...bankImportsQueryOptions,
    enabled: false,
    select: (list) => list.mapper,
  });
  const proposing = useRef<AbortController | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next && !openRef.current) {
        firstRunRef.current = place.isFirstRun();
        setFirstRunState(firstRunRef.current);
        putImported(null);
      }
      openRef.current = next;
      setOpenState(next);
      if (!next) putImported(null);
    },
    [place, putImported],
  );

  const show = useCallback(
    (next: ImportStep) => {
      setOpen(true);
      setStep(next);
    },
    [setOpen, setStep],
  );

  const reopen = useCallback(
    (next: ImportStep) =>
      BUSY.includes(currentRef.current.kind) || isSameStep(currentRef.current, next)
        ? show(currentRef.current)
        : show(next),
    [show],
  );

  const announceFailure = useCallback(
    (failure: ShownFailure, check: () => void) => {
      if (showsCurrent() || (failure.kind === 'failed' && failure.toasted)) return;
      notice.failure(noticeTitle(failure), {
        id: NOTICE_IDS.failed,
        action: {label: 'Check', run: check},
      });
    },
    [showsCurrent],
  );

  const showFailure = useCallback(
    (
      failure: ShownFailure,
      files: File[],
      keep = failure.kind === 'failed' || failure.retry || failure.mapFile !== null,
    ) => {
      const refused: ImportStep = {
        kind: 'choose',
        files: keep ? files : [],
        failure,
        refused: files.map(({name}) => name),
      };
      advance(refused);
      announceFailure(failure, () => reopen(refused));
    },
    [advance, announceFailure, reopen],
  );

  const showFailed = useCallback(
    (error: unknown, files: File[]) => {
      if (error instanceof SessionChangedError) {
        setBankId(null);
        return advance(START);
      }
      const failure = toFailure(error, {mapper});
      if (failure.kind === 'question') {
        const question: ImportStep = {...failure, files};
        advance(question);
        if (!showsCurrent())
          notice.failure(ACCOUNT_QUESTION_TITLE, {
            id: NOTICE_IDS.question,
            action: {label: 'Choose', run: () => reopen(question)},
          });
        return;
      }
      showFailure(failure, files);
    },
    [advance, mapper, reopen, setBankId, showFailure, showsCurrent],
  );

  const showFound = useCallback(
    (found: Extract<ImportStep, {kind: 'found'}>) => {
      if (BUSY.includes(currentRef.current.kind)) return show(currentRef.current);
      setBankId(found.bankId);
      reopen(found);
    },
    [reopen, setBankId, show],
  );

  const run = useCallback(
    async (
      files: File[],
      {accountChoices, ...started}: ReadingFrom & {accountChoices?: Record<string, string>} = {},
    ) => {
      const refusal = refuseUnread(files);
      if (refusal) {
        const failure = describeRefusal(refusal);
        if (failure.kind === 'refused') return showFailure(failure, files);
      }
      const attempt = ++reading.current;
      kept.current.clear();
      const chosen: ImportStep = {kind: 'choose', files, failure: null};
      kept.current.set(addressKey(importAddress(chosen, bankRef.current)), chosen);
      advance({kind: 'reading', files, ...started});
      try {
        const preview = await afterLanding(
          previewFiles({files, accountChoices, bankId: bankRef.current}),
        );
        if (attempt !== reading.current) return;
        if (preview.rowCount === 0) return showFailure(refuseHere('no_transactions'), files);
        const found = {
          kind: 'found',
          files,
          accountChoices,
          bankId: bankRef.current,
          importId: crypto.randomUUID(),
          preview,
        } satisfies ImportStep;
        advance(found);
        if (!showsCurrent())
          notice(FOUND_TITLE, {
            id: NOTICE_IDS.found,
            action: {label: 'Check', run: () => showFound(found)},
          });
      } catch (error) {
        if (attempt === reading.current) showFailed(error, files);
      }
    },
    [advance, previewFiles, showFailed, showFailure, showFound, showsCurrent],
  );

  const nameAccounts = useCallback(
    async (found: BankImportPreview, names: readonly string[], summary: BankImportSummary) => {
      const accountIds = importedAccountIds(found.accounts, summary);
      const renames = found.accounts.flatMap((account, index) => {
        const alias = typedAlias(account, names[index] ?? '');
        const accountId = accountIds[index];
        return alias === undefined || !accountId ? [] : [{account, accountId, alias}];
      });
      if (renames.length === 0) return;
      let connections: BankConnection[] = [];
      try {
        connections = await readConnections();
      } catch (error) {
        if (isReportedElsewhere(error)) return;
      }
      const known = realAccountNames(connections.flatMap(({bankAccounts}) => bankAccounts));
      await Promise.all(
        renames.map(async ({account, accountId, alias}) => {
          const connection = connections.find(({bankAccounts}) =>
            bankAccounts.some(({id}) => id === accountId),
          );
          try {
            if (!connection) throw new Error('The account is not listed yet');
            await updateBankAccount({connectionId: connection.id, accountId, alias});
          } catch (error) {
            if (error instanceof SessionChangedError || wasToasted(error)) return;
            const name = withoutAccountNumbers(known.get(accountId) ?? realAccountName(account));
            notice.failure(`Couldn't rename ${name}`, {
              description: 'The import is done. Rename the account on Accounts.',
              id: `bank-import-rename-${accountId}`,
            });
          }
        }),
      );
    },
    [readConnections, updateBankAccount],
  );

  const importFound = useCallback(
    async (found: Extract<ImportStep, {kind: 'found'}>, names: readonly string[]) => {
      const {files, accountChoices, bankId, importId, preview} = found;
      const connected = queryClient.getQueryData(bankConnectionsQueryOptions.queryKey);
      const importing: ImportStep = {
        kind: 'importing',
        files,
        found: {...found, names, failure: undefined},
        fillsHome: isInSetup(currentAccount) || (connected !== undefined && hasNoData(connected)),
      };
      advance(importing);
      const saveAndName = async () => {
        const summary = await importFiles({
          files,
          accountChoices,
          bankId,
          importId,
          mayHaveArrived: found.failure?.kind === 'failed' && found.failure.mayHaveArrived,
        });
        const isFirst = importing.fillsHome || firstHomeOf(ownerId) !== null;
        if (isFirst && ownerId && summary.rowsAdded + summary.rowsDoubtful > 0)
          keepFirstHome(ownerId, summary.id);
        notice.close(NOTICE_IDS.failed);
        await nameAccounts(preview, names, summary);
        if (buildingHome(importing, firstRunRef.current))
          await queryClient.refetchQueries({queryKey: bankConnectionsQueryOptions.queryKey});
        kept.current.clear();
        return summary;
      };
      try {
        const summary = await afterLanding(saveAndName());
        const isShown = showsCurrent();
        putCurrent(START);
        const done: ImportStep = {kind: 'summary', summary};
        if (isShown) return setStep(done);
        notice(summaryTitle(summary), {
          id: `bank-import-${summary.id}`,
          action: {label: 'View', run: () => show(done)},
        });
      } catch (error) {
        const failure = error instanceof SessionChangedError ? null : toFailure(error, {mapper});
        if (failure?.kind === 'failed' || (failure?.kind === 'refused' && failure.retry)) {
          const kept = {...found, names, failure};
          advance(kept);
          announceFailure(failure, () =>
            currentRef.current === kept ? showFound(kept) : reopen(currentRef.current),
          );
          return;
        }
        showFailed(error, files);
      }
    },
    [
      advance,
      announceFailure,
      importFiles,
      currentAccount,
      mapper,
      nameAccounts,
      ownerId,
      putCurrent,
      queryClient,
      reopen,
      setStep,
      show,
      showFailed,
      showFound,
      showsCurrent,
    ],
  );

  const propose = useCallback(
    async (files: File[], failure: Refused) => {
      const file = failure.mapFile;
      if (file === null) return;
      const controller = new AbortController();
      proposing.current = controller;
      advance({kind: 'proposing', files, file, failure});
      try {
        const proposal = await afterLanding(
          proposeLayout({
            file: files[file - 1],
            bankId: bankRef.current,
            signal: controller.signal,
          }),
        );
        if (controller.signal.aborted) return;
        const preview: ImportStep = {
          kind: 'preview',
          files,
          file,
          failure,
          proposal,
          accountLine: proposal.mapping.accountLine,
        };
        advance(preview);
        if (!showsCurrent())
          notice(COLUMNS_TITLE, {
            id: NOTICE_IDS.columns,
            action: {label: 'Check', run: () => reopen(preview)},
          });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SessionChangedError) return showFailed(error, files);
        const next = toFailure(error, {mapper, file});
        if (next.kind === 'question') return;
        showFailure(next, files, next.kind === 'failed' || next.mapFile !== null);
      } finally {
        if (proposing.current === controller) proposing.current = null;
      }
    },
    [advance, mapper, proposeLayout, reopen, showFailed, showFailure, showsCurrent],
  );

  const cancelProposal = useCallback(() => {
    proposing.current?.abort();
    proposing.current = null;
    const step = currentRef.current;
    if (step.kind === 'proposing')
      setStep({kind: 'choose', files: step.files, failure: step.failure});
  }, [setStep]);

  const openRows = useCallback(() => {
    list(true);
    setLeftList(null);
    place.show(
      {...importAddress(currentRef.current, bankRef.current), step: 'rows'},
      {replace: false},
    );
  }, [list, place]);

  const changeColumns = useCallback(
    (step: ColumnsStep) => {
      const opened: ChangeColumnsStep = {...step, kind: 'change'};
      const before = kept.current.get(addressKey(importAddress(opened, bankRef.current)));
      const isSameLayout = before?.kind === 'change' && before.proposal === step.proposal;
      advance(isSameLayout ? {...opened, draft: before.draft} : opened);
    },
    [advance],
  );

  const checkColumns = useCallback(() => {
    const step = currentRef.current;
    if (step.kind === 'change') advance(checkOf(step));
  }, [advance]);

  const correctColumns = useCallback(
    async (
      step: ChangeColumnsStep | ColumnsStep,
      mapping: CorrectBankImportLayoutProposalRequest,
    ) => {
      const {files, file, proposal} = step;
      const answer = startAnswer();
      try {
        const corrected = await afterLanding(
          correctLayout({proposalId: proposal.id, file: files[file - 1], mapping}),
        );
        if (!answer.counts()) return;
        const read = checkOf({...step, proposal: {...proposal, ...corrected}});
        if (step.kind === 'preview') return keepTyped(read);
        keepTyped({...read, kind: 'change'});
        advance(read);
      } catch (error) {
        if (!answer.counts()) return;
        const refused = toFailure(error, {mapper, file});
        if (refused.kind !== 'refused' || refused.code !== 'layout_proposal_expired') throw error;
        showFailure(refused, files, refused.mapFile !== null);
      }
    },
    [advance, correctLayout, startAnswer, keepTyped, mapper, showFailure],
  );

  const readDatesAs = useCallback(
    (step: ColumnsStep, dateFormat: BankImportDateFormat) => {
      const draft = {...draftOf(step.proposal.mapping), dateFormat};
      return correctColumns(step, correctionOf(draft, step.accountLine));
    },
    [correctColumns],
  );

  const confirmProposal = useCallback(
    async (step: ColumnsStep, request: ConfirmBankImportLayoutProposalRequest) => {
      const {files, file, proposal} = step;
      const answer = startAnswer();
      const save = () =>
        confirmLayout({proposalId: proposal.id, ...request, version: proposal.version});
      let readAgain: BankImportCorrectedLayoutProposal | undefined;
      const saveOrReadAgain = async () => {
        try {
          await save();
        } catch (error) {
          const isChanged = error instanceof HttpError && errorCode(error, ['preview_changed']);
          if (!isChanged || !answer.counts()) throw error;
          const {mapping} = proposal;
          readAgain = await correctLayout({
            proposalId: proposal.id,
            file: files[file - 1],
            mapping: correctionOf(draftOf(mapping), mapping.accountLine),
          });
          if (!answer.counts() || readAgain.version !== proposal.version) throw error;
          await save();
        }
      };
      try {
        await afterLanding(saveOrReadAgain());
      } catch (error) {
        if (!answer.counts()) return;
        if (readAgain && readAgain.version !== proposal.version)
          advance({...step, proposal: {...proposal, ...readAgain}});
        const failure = toFailure(error, {mapper, file});
        if (failure.kind !== 'refused') throw error;
        showFailure(failure, files, failure.mapFile !== null);
        return;
      }
      if (answer.counts()) await run(files, {answered: step});
    },
    [advance, confirmLayout, correctLayout, startAnswer, mapper, run, showFailure],
  );

  const refuseFolder = useCallback(() => {
    if (BUSY.includes(currentRef.current.kind)) return;
    setStep({kind: 'choose', files: [], failure: refuseHere('folder_unread')});
  }, [setStep]);

  const {mutate: saveSetup} = useSaveSetup();
  const pickBank = useCallback(
    (id: string) => {
      saveSetup({statementBankId: id});
      setBankId(id);
      setStep(FRESH);
    },
    [saveSetup, setBankId, setStep],
  );

  const openNew = useCallback(
    ({startsOver = false, bankId = null}: {startsOver?: boolean; bankId?: PickedBankId} = {}) => {
      notice.close(NOTICE_IDS.failed);
      setOpen(true);
      const current = currentRef.current;
      if (BUSY.includes(current.kind) || (!startsOver && isUnsettled(current)))
        return setStep(current);
      setBankId(bankId);
      setBankSearch(NO_SEARCH);
      setStep(bankId ? FRESH : START);
    },
    [setBankId, setOpen, setStep],
  );

  const goOn = useCallback(() => {
    Object.values(NOTICE_IDS).forEach((id) => notice.close(id));
    show(currentRef.current);
  }, [show]);

  const importAnother = useCallback(
    ({bankId}: BankImportSummary) => {
      if (BUSY.includes(currentRef.current.kind)) return setStep(currentRef.current);
      setBankId(bankId !== null && isPickable(bankId) ? bankId : null);
      setStep(FRESH);
    },
    [setBankId, setStep],
  );

  const importDropped = useCallback(
    (files: File[]) => {
      setOpen(true);
      putImported(null);
      if (BUSY.includes(currentRef.current.kind)) return setStep(currentRef.current);
      notice.close(NOTICE_IDS.failed);
      setBankId(null);
      void run(files);
    },
    [putImported, run, setBankId, setOpen, setStep],
  );

  const miss = useCallback(() => {
    setOpen(false);
    place.missing();
  }, [place, setOpen]);

  const openImported = useCallback(
    async (to: OpenedAt, importId: string, question?: number) => {
      const opening: ImportedStep = {kind: 'opening', to, importId, question};
      putImported(opening);
      const isWaiting = () => importedRef.current === opening;
      try {
        const {imports} = await afterLanding(queryClient.ensureQueryData(bankImportsQueryOptions));
        if (!isWaiting()) return;
        const summary = imports.find(({id}) => id === importId);
        if (!summary) return miss();
        if (to === 'remove') return putImported({kind: 'remove', summary});
        if (to === 'rows') return putImported({kind: 'listed', summary});
        if (to === 'not-added' || to === 'sync-removed') {
          const list = to === 'not-added' ? 'not_in_bank' : 'removed_by_sync';
          if (neverSentCount(summary, list) > 0)
            return putImported({kind: 'neverSent', summary, list});
        }
        if (to === 'duplicates' && summary.rowsDoubtful > 0)
          return putImported({kind: 'review', summary, at: question ?? 1, answers: {}});
        setStep({kind: 'summary', summary});
      } catch (error) {
        if (isWaiting()) putImported({...opening, error});
      }
    },
    [miss, putImported, queryClient, setStep],
  );

  const follow = useCallback(
    (address: ImportAddress) => {
      const {step: to, bank, import: importId, question} = address;
      const wasShown = showsCurrent();
      setOpen(true);
      setLeftList(to === 'rows' ? null : listOf(importedRef.current, isListingRef.current));
      if (
        to === 'summary' ||
        to === 'duplicates' ||
        to === 'remove' ||
        to === 'not-added' ||
        to === 'sync-removed' ||
        (to === 'rows' && importId)
      ) {
        if (!importId) return miss();
        const shown = importedRef.current;
        if (shown && addressKey(importAddress(shown, null)) === addressKey(address)) return;
        if (to === 'duplicates' && shown?.kind === 'review' && shown.summary.id === importId)
          return putImported({...shown, at: question ?? 1});
        if (to === 'summary' && isList(shown) && shown.summary.id === importId)
          return putImported({kind: 'summary', summary: shown.summary});
        return void openImported(to, importId, question);
      }
      putImported(null);
      const current = currentRef.current;
      const isRows = to === 'rows';
      list(isRows && CHECK.includes(current.kind));
      if (isListingRef.current) return;
      const currentAddress = importAddress(current, bankRef.current);
      if (addressKey(currentAddress) === addressKey(address)) return;
      if (current.kind === 'importing' || (!wasShown && BUSY.includes(current.kind)))
        return place.show(currentAddress, {replace: true});
      reading.current += 1;
      proposing.current?.abort();
      proposing.current = null;
      if (to === 'bank') return putCurrent(START);
      setBankId(bank !== undefined && isPickable(bank) ? bank : null);
      const shown = kept.current.get(addressKey(isRows ? {...address, step: 'check'} : address));
      if (shown) {
        list(isRows);
        return putCurrent(shown);
      }
      if (to === 'file') return putCurrent(FRESH);
      setStep(to === 'tell' || to === 'told' ? FRESH : LOST);
    },
    [
      list,
      miss,
      openImported,
      place,
      putCurrent,
      putImported,
      setBankId,
      setOpen,
      setStep,
      showsCurrent,
    ],
  );

  return {
    open,
    close: place.close,
    firstRun,
    setOpen,
    current,
    step: imported ?? current,
    isListing: isListing && imported === null,
    leftList,
    openRows,
    rowsViewOf,
    keepRowsView,
    setStep,
    bankId,
    pickBank,
    pickerCountry,
    setPickerCountry,
    bankSearch,
    setBankSearch,
    show,
    run,
    importFound,
    keepTyped,
    openNew,
    goOn,
    importDropped,
    importAnother,
    follow,
    openImported,
    propose,
    cancelProposal,
    changeColumns,
    checkColumns,
    correctColumns,
    confirmProposal,
    readDatesAs,
    refuseFolder,
  };
}

export type FileImportController = ReturnType<typeof useFileImport>;
