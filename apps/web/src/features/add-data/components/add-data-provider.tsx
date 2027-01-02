import {useMatch} from '@tanstack/react-router';
import {
  type ReactNode,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {PageFileDrop} from '@/features/file-import/components/page-file-drop';
import type {ImportStep} from '@/features/file-import/utils/import-step';
import {
  isInSetup,
  useBankSync,
  useCurrentAccount,
  useLockedInDemo,
} from '@/hooks/use-current-account';
import {useKnownSize} from '@/hooks/use-known-size';
import {type Opener, useReturnFocus} from '@/hooks/use-return-focus';
import {takeConnectingBank} from '@/utils/connecting-bank';
import {IN_SETUP} from '@/utils/known-sizes';

import {useConnectBank} from '../api/use-connect-bank';
import {
  type AddData,
  type AddDataAsk,
  AddDataContext,
  type ConnectResult,
  type StepsState,
  useAddData,
} from '../use-add-data';
import {ADD_DATA_PATH} from '../utils/add-data-address';
import type {StepsHandle} from './add-data-steps';

const loadSteps = () => import('./add-data-steps');
const AddDataSteps = lazy(() => loadSteps().then((module) => ({default: module.AddDataSteps})));

const IMPORT_ANSWER_WAIT_MS = 1800;

export function AddDataProvider({children}: {children: ReactNode}) {
  const imports = useBankImports();
  const importOn = imports.state === 'on';
  const isImportOff = imports.state === 'off';
  const importSettled = imports.state !== 'unknown' || imports.isError;
  const [isWaitOver, setIsWaitOver] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsWaitOver(true), IMPORT_ANSWER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const awaitsImportAnswer = !importSettled && !isWaitOver && imports.fetchStatus !== 'paused';
  const bankSync = useBankSync();
  const {connect, isStarting} = useConnectBank();
  const [wanted, setWanted] = useState(false);
  const [steps, setSteps] = useState<StepsState>({open: false, busy: false});
  const stepsRef = useRef<StepsHandle | null>(null);
  const pending = useRef<AddDataAsk | null>(null);
  const isShown = useMatch({from: ADD_DATA_PATH, shouldThrow: false}) !== undefined;
  if (isShown && !wanted) setWanted(true);
  const rememberOpener = useReturnFocus('Add data');
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const accountId = currentAccount?.id;
  useKnownSize(IN_SETUP, currentAccount ? Number(isInSetup(currentAccount)) : undefined);
  const firstRunRef = useRef(false);

  const ask = useCallback(
    (next: AddDataAsk, event?: Opener) => {
      rememberOpener(event);
      if (stepsRef.current) return stepsRef.current.answer(next);
      if (pending.current?.kind !== 'drop') pending.current = next;
      setWanted(true);
    },
    [rememberOpener],
  );
  const attach = useCallback((handle: StepsHandle | null) => {
    stepsRef.current = handle;
    const waiting = pending.current;
    if (!handle || !waiting) return;
    pending.current = null;
    handle.answer(waiting);
  }, []);

  const actions = useMemo(
    () => ({
      openMenu: (event?: Opener) => ask({kind: 'menu'}, event),
      openHistory: (event?: Opener) => ask({kind: 'history'}, event),
      openImport: (event?: Opener) => ask({kind: 'import'}, event),
      openBankFile: (bankId: string, event?: Opener) => ask({kind: 'import', bankId}, event),
      openConnect: (event?: Opener) => ask({kind: 'connect'}, event),
      showImport: (step: ImportStep, event?: Opener) => ask({kind: 'show', step}, event),
      connectReturned: (result: ConnectResult, entry: string) =>
        ask({kind: 'returned', result, connecting: takeConnectingBank(accountId), entry}),
      importDropped: (files: File[]) => ask({kind: 'drop', files}),
      setFirstRun: (shown: boolean) => {
        firstRunRef.current = shown;
      },
    }),
    [accountId, ask],
  );
  const value = useMemo<AddData>(
    () => ({
      ...actions,
      dropEnabled: !steps.open && !steps.busy,
      importOn,
      isImportOff,
      awaitsImportAnswer,
      bankSync,
      isStarting,
    }),
    [actions, awaitsImportAnswer, bankSync, importOn, isImportOff, isStarting, steps],
  );

  return (
    <AddDataContext.Provider value={value}>
      {children}
      {wanted && (
        <Suspense fallback={null}>
          <AddDataSteps
            ref={attach}
            firstRunRef={firstRunRef}
            importOn={importOn}
            isImportOff={isImportOff}
            awaitsImportAnswer={awaitsImportAnswer}
            bankSync={bankSync}
            onConnect={connect}
            isStarting={isStarting}
            onState={setSteps}
          />
        </Suspense>
      )}
    </AddDataContext.Provider>
  );
}

export function AddDataDrop() {
  const {importOn, dropEnabled, importDropped} = useAddData();
  const isLocked = useLockedInDemo('POST /bank-imports');
  return <PageFileDrop enabled={importOn && dropEnabled && !isLocked} onFiles={importDropped} />;
}
