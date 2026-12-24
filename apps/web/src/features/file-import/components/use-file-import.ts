import {isCancelledError, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankConnection,
  BankImportAccountQuestion,
  BankImportErrorCode,
  BankImportLayoutProposal,
  BankImportPreview,
  BankImportSummary,
  ConfirmBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {type SetStateAction, useCallback, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {accountName, accountNames} from '@/features/banking/utils/bank-account-name';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {HttpError, NetworkError, SessionChangedError, wasToasted} from '@/utils/api';

import {useUpdateBankAccount} from '../api/use-bank-account-settings';
import {bankImportsQueryOptions} from '../api/use-bank-imports';
import {useImportFiles} from '../api/use-import-files';
import {useConfirmLayout, useProposeLayout, useRejectLayout} from '../api/use-layout-proposals';
import {usePreviewFiles} from '../api/use-preview-files';
import {importedAccountIds, typedAlias} from '../utils/found-accounts';
import {summaryTitle} from '../utils/import-format';
import {type PickedBankId, likelyPickerCountry} from '../utils/picked-bank';
import {
  type ImportFailure,
  LAYOUT_DISCARDED_COPY,
  describeRefusal,
  refuseBySize,
  toBankImportError,
} from '../utils/refusal-copy';

type Refused = Extract<ImportFailure, {kind: 'refused'}>;

export type ImportStep =
  | {kind: 'bank'}
  | {kind: 'bankCountry'}
  | {kind: 'choose'; files: File[]; failure: ImportFailure | null}
  | {kind: 'reading'; files: File[]}
  | {
      kind: 'found';
      files: File[];
      accountChoices?: Record<string, string>;
      bankId: PickedBankId;
      preview: BankImportPreview;
      names?: readonly string[];
      failure?: ImportFailure;
    }
  | {kind: 'importing'; files: File[]}
  | {
      kind: 'question';
      files: File[];
      code: BankImportErrorCode;
      questions: BankImportAccountQuestion[];
    }
  | {kind: 'proposing'; files: File[]; file: number; failure: Refused}
  | {
      kind: 'preview';
      files: File[];
      file: number;
      failure: Refused;
      proposal: BankImportLayoutProposal;
    }
  | {kind: 'summary'; summary: BankImportSummary}
  | {kind: 'review'; summary: BankImportSummary; count: number}
  | {kind: 'remove'; summary: BankImportSummary}
  | {kind: 'tell'; back: Extract<ImportStep, {kind: 'choose'}>}
  | {kind: 'told'};

const START: ImportStep = {kind: 'bank'};
const FRESH: ImportStep = {kind: 'choose', files: [], failure: null};

export const BUSY: readonly ImportStep['kind'][] = ['reading', 'importing', 'proposing'];

export const isUnsettled = (step: ImportStep) =>
  BUSY.includes(step.kind) ||
  (step.kind === 'choose' && step.failure !== null && step.files.length > 0) ||
  (step.kind === 'found' && step.failure !== undefined);

export const ACCOUNT_QUESTION_TITLE = 'Which account is this?';
export const FOUND_TITLE = 'Check before you import';
export const IMPORT_FAILED_TITLE = "Couldn't import these files";

const NOTICE_IDS = {
  failed: 'bank-import-failed',
  question: 'bank-import-question',
  found: 'bank-import-found',
};

function toFailure(
  error: unknown,
  files: readonly File[],
  options: {mapper: boolean; file?: number},
): ImportFailure {
  if (error instanceof HttpError && !(error instanceof NetworkError)) {
    const refusal = toBankImportError(error.status, error.body);
    if (refusal)
      return describeRefusal(
        options.file === undefined ? refusal : {...refusal, file: options.file},
        files.map((file) => file.name),
        options,
      );
  }
  return {kind: 'failed', error, toasted: error instanceof HttpError && error.toasted};
}

export function useFileImport({
  onShow,
  startsFirstRun,
}: {onShow?: () => void; startsFirstRun?: () => boolean} = {}) {
  const queryClient = useQueryClient();
  const [open, setOpenState] = useState(false);
  const [step, setStepState] = useState<ImportStep>(START);
  const stepRef = useRef<ImportStep>(START);
  const setStep = useCallback((next: SetStateAction<ImportStep>) => {
    stepRef.current = typeof next === 'function' ? next(stepRef.current) : next;
    setStepState(stepRef.current);
  }, []);
  const openRef = useRef(false);
  const [firstRun, setFirstRunState] = useState(false);
  const firstRunRef = useRef(false);
  const [bankId, setBankIdState] = useState<PickedBankId>(null);
  const bankRef = useRef<PickedBankId>(null);
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const [chosenCountry, setPickerCountry] = useState<string | null>(null);
  const pickerCountry = chosenCountry ?? likelyPickerCountry(currentAccount?.timeZone);
  const setBankId = useCallback((next: PickedBankId) => {
    bankRef.current = next;
    setBankIdState(next);
  }, []);
  const {importFiles} = useImportFiles();
  const {previewFiles} = usePreviewFiles();
  const {updateBankAccount} = useUpdateBankAccount();
  const {proposeLayout} = useProposeLayout();
  const {confirmLayout} = useConfirmLayout();
  const {rejectLayout} = useRejectLayout();
  const {data: mapper = false} = useQuery({
    ...bankImportsQueryOptions,
    enabled: false,
    select: (list) => list.mapper,
  });
  const proposing = useRef<AbortController | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next && !openRef.current) {
        firstRunRef.current = startsFirstRun?.() ?? false;
        setFirstRunState(firstRunRef.current);
      }
      openRef.current = next;
      setOpenState(next);
      if (!next && proposing.current) {
        proposing.current.abort();
        proposing.current = null;
        setStep((current) =>
          current.kind === 'proposing'
            ? {kind: 'choose', files: current.files, failure: current.failure}
            : current,
        );
      }
    },
    [setStep, startsFirstRun],
  );

  const show = useCallback(
    (next: ImportStep) => {
      onShow?.();
      setStep(next);
      setOpen(true);
    },
    [onShow, setOpen, setStep],
  );

  const reopen = useCallback(
    (next: ImportStep) =>
      BUSY.includes(stepRef.current.kind) ? show(stepRef.current) : show(next),
    [show],
  );

  const showFailure = useCallback(
    (failure: Exclude<ImportFailure, {kind: 'question'}>, files: File[]) => {
      const keep = failure.kind === 'failed' || failure.retry || failure.mapFile !== null;
      setStep({kind: 'choose', files: keep ? files : [], failure});
      if (!openRef.current && !(failure.kind === 'failed' && failure.toasted))
        notice.failure(failure.kind === 'refused' ? failure.title : IMPORT_FAILED_TITLE, {
          id: NOTICE_IDS.failed,
        });
    },
    [setStep],
  );

  const showFailed = useCallback(
    (error: unknown, files: File[]) => {
      if (error instanceof SessionChangedError) {
        setBankId(null);
        return setStep(START);
      }
      const failure = toFailure(error, files, {mapper});
      if (failure.kind === 'question') {
        const question: ImportStep = {...failure, files};
        setStep(question);
        if (!openRef.current)
          notice.failure(ACCOUNT_QUESTION_TITLE, {
            id: NOTICE_IDS.question,
            action: {label: 'Choose', run: () => reopen(question)},
          });
        return;
      }
      showFailure(failure, files);
    },
    [mapper, reopen, setBankId, setStep, showFailure],
  );

  const showFound = useCallback(
    (found: Extract<ImportStep, {kind: 'found'}>) => {
      if (BUSY.includes(stepRef.current.kind)) return show(stepRef.current);
      setBankId(found.bankId);
      show(found);
    },
    [setBankId, show],
  );

  const run = useCallback(
    async (files: File[], accountChoices?: Record<string, string>) => {
      const tooLarge = refuseBySize(files);
      if (tooLarge) {
        const failure = describeRefusal(
          tooLarge,
          files.map((file) => file.name),
        );
        if (failure.kind === 'refused') return showFailure(failure, files);
      }
      setStep({kind: 'reading', files});
      try {
        const preview = await previewFiles({files, accountChoices, bankId: bankRef.current});
        const found = {
          kind: 'found',
          files,
          accountChoices,
          bankId: bankRef.current,
          preview,
        } satisfies ImportStep;
        setStep(found);
        if (!openRef.current)
          notice(FOUND_TITLE, {
            id: NOTICE_IDS.found,
            action: {label: 'Check', run: () => showFound(found)},
          });
      } catch (error) {
        showFailed(error, files);
      }
    },
    [previewFiles, setStep, showFailed, showFailure, showFound],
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
        connections = await queryClient.fetchQuery(bankConnectionsQueryOptions);
      } catch (error) {
        if (isCancelledError(error) || error instanceof SessionChangedError || wasToasted(error))
          return;
      }
      const known = accountNames(connections.flatMap(({bankAccounts}) => bankAccounts));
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
            const name = known.get(accountId) ?? accountName(account);
            notice.failure(`Couldn't rename ${name}`, {
              description: 'The import is done. Rename the account on Accounts.',
              id: `bank-import-rename-${accountId}`,
            });
          }
        }),
      );
    },
    [queryClient, updateBankAccount],
  );

  const importFound = useCallback(
    async (found: Extract<ImportStep, {kind: 'found'}>, names: readonly string[]) => {
      const {files, accountChoices, bankId, preview} = found;
      setStep({kind: 'importing', files});
      try {
        const summary = await importFiles({files, accountChoices, bankId});
        notice.close(NOTICE_IDS.failed);
        await nameAccounts(preview, names, summary);
        const firstRun = firstRunRef.current;
        if (firstRun)
          await queryClient.refetchQueries({queryKey: bankConnectionsQueryOptions.queryKey});
        setStep({kind: 'summary', summary});
        if (firstRun && openRef.current) setOpen(false);
        if (!openRef.current)
          notice(summaryTitle(summary), {
            id: `bank-import-${summary.id}`,
            action: {label: 'View', run: () => reopen({kind: 'summary', summary})},
          });
      } catch (error) {
        const failure =
          error instanceof SessionChangedError ? null : toFailure(error, files, {mapper});
        if (failure?.kind === 'failed' || (failure?.kind === 'refused' && failure.retry)) {
          const kept = {...found, names, failure};
          setStep(kept);
          if (!openRef.current && !(failure.kind === 'failed' && failure.toasted))
            notice.failure(failure.kind === 'refused' ? failure.title : IMPORT_FAILED_TITLE, {
              id: NOTICE_IDS.failed,
              action: {
                label: 'Check',
                run: () => (stepRef.current === kept ? showFound(kept) : reopen(stepRef.current)),
              },
            });
          return;
        }
        showFailed(error, files);
      }
    },
    [
      importFiles,
      mapper,
      nameAccounts,
      queryClient,
      reopen,
      setOpen,
      setStep,
      showFailed,
      showFound,
    ],
  );

  const propose = useCallback(
    async (files: File[], failure: Refused) => {
      const file = failure.mapFile;
      if (file === null) return;
      const controller = new AbortController();
      proposing.current = controller;
      setStep({kind: 'proposing', files, file, failure});
      try {
        const proposal = await proposeLayout({
          file: files[file - 1],
          bankId: bankRef.current,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setStep({kind: 'preview', files, file, failure, proposal});
      } catch (error) {
        if (controller.signal.aborted || error instanceof SessionChangedError) return;
        const next = toFailure(error, files, {mapper, file});
        if (next.kind === 'question') return;
        const keep = next.kind === 'failed' || next.mapFile !== null;
        setStep({kind: 'choose', files: keep ? files : [], failure: next});
      } finally {
        if (proposing.current === controller) proposing.current = null;
      }
    },
    [mapper, proposeLayout, setStep],
  );

  const cancelProposal = useCallback(() => {
    proposing.current?.abort();
    proposing.current = null;
    setStep((current) =>
      current.kind === 'proposing'
        ? {kind: 'choose', files: current.files, failure: current.failure}
        : current,
    );
  }, [setStep]);

  const confirmProposal = useCallback(
    async (
      step: Extract<ImportStep, {kind: 'preview'}>,
      request: ConfirmBankImportLayoutProposalRequest,
    ) => {
      try {
        await confirmLayout({proposalId: step.proposal.id, ...request});
      } catch (error) {
        const failure = toFailure(error, step.files, {mapper, file: step.file});
        if (failure.kind !== 'refused') throw error;
        setStep({kind: 'choose', files: failure.mapFile !== null ? step.files : [], failure});
        return;
      }
      await run(step.files);
    },
    [confirmLayout, mapper, run, setStep],
  );

  const rejectProposal = useCallback(
    (step: Extract<ImportStep, {kind: 'preview'}>) => {
      // apps/web/docs/file-import.md, "File import screens": a failed discard is ignored.
      void rejectLayout(step.proposal.id).catch(() => undefined);
      setStep({
        kind: 'choose',
        files: [],
        failure: {
          kind: 'refused',
          code: 'layout_unknown',
          ...LAYOUT_DISCARDED_COPY,
          retry: false,
          mapFile: null,
        },
      });
    },
    [rejectLayout, setStep],
  );

  const pickBank = useCallback(
    (id: string) => {
      setBankId(id);
      setStep(FRESH);
    },
    [setBankId, setStep],
  );

  const openNew = useCallback(() => {
    if (isUnsettled(stepRef.current)) notice.close(NOTICE_IDS.failed);
    else {
      setBankId(null);
      setStep(START);
    }
    setOpen(true);
  }, [setBankId, setOpen, setStep]);

  const importDropped = useCallback(
    (files: File[]) => {
      onShow?.();
      setOpen(true);
      if (BUSY.includes(stepRef.current.kind)) return;
      notice.close(NOTICE_IDS.failed);
      setBankId(null);
      void run(files);
    },
    [onShow, run, setBankId, setOpen],
  );

  return {
    open,
    firstRun,
    setOpen,
    step,
    setStep,
    bankId,
    pickBank,
    pickerCountry,
    setPickerCountry,
    show,
    run,
    importFound,
    openNew,
    importDropped,
    propose,
    cancelProposal,
    confirmProposal,
    rejectProposal,
  };
}

export type FileImportController = ReturnType<typeof useFileImport>;
