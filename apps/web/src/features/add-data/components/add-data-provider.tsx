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
import type {ImportStep} from '@/features/file-import/components/use-file-import';
import {useBankSync} from '@/hooks/use-current-account';

import {takeConnectingBank, useConnectBank} from '../api/use-connect-bank';
import {
  type AddData,
  type AddDataAsk,
  AddDataContext,
  type ConnectResult,
  type Connecting,
  type Opener,
  type StepsState,
  useAddData,
} from '../use-add-data';
import {useReturnFocus} from '../use-return-focus';
import {ADD_DATA_PATH} from '../utils/add-data-address';
import type {StepsHandle} from './add-data-steps';

const loadSteps = () => import('./add-data-steps');
const AddDataSteps = lazy(() => loadSteps().then((module) => ({default: module.AddDataSteps})));

const IMPORT_ANSWER_WAIT_MS = 1800;

export function AddDataProvider({children}: {children: ReactNode}) {
  const imports = useBankImports();
  const importOn = imports.state === 'on';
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
  const rememberOpener = useReturnFocus();
  // React: StrictMode runs effects twice in development.
  const returnedBank = useRef<Connecting | null>(null);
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
      openImport: (event?: Opener) => ask({kind: 'import'}, event),
      openConnect: (event?: Opener) => ask({kind: 'connect'}, event),
      showImport: (step: ImportStep, event?: Opener) => ask({kind: 'show', step}, event),
      connectReturned: (result: ConnectResult) => {
        const connecting = takeConnectingBank() ?? returnedBank.current;
        returnedBank.current = connecting;
        ask({kind: 'returned', result, connecting});
      },
      importDropped: (files: File[]) => ask({kind: 'drop', files}),
      setFirstRun: (shown: boolean) => {
        firstRunRef.current = shown;
      },
    }),
    [ask],
  );
  const value = useMemo<AddData>(
    () => ({
      ...actions,
      dropEnabled: !steps.open && !steps.busy,
      importOn,
      importSettled,
      awaitsImportAnswer,
      bankSync,
      isStarting,
    }),
    [actions, awaitsImportAnswer, bankSync, importOn, importSettled, isStarting, steps],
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
            importSettled={importSettled}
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
  return <PageFileDrop enabled={importOn && dropEnabled} onFiles={importDropped} />;
}
