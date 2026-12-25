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

import {notice} from '@/components/core/notice';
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
  type Opener,
  type SheetState,
  useAddData,
} from '../use-add-data';
import type {SheetHandle} from './add-data-sheet';
import type {ConnectingBank} from './connect-bank-steps';

const AddDataSheet = lazy(() =>
  import('./add-data-sheet').then((module) => ({default: module.AddDataSheet})),
);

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
  const [sheet, setSheet] = useState<SheetState>({open: false, busy: false});
  const sheetRef = useRef<SheetHandle | null>(null);
  const pending = useRef<AddDataAsk | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  // React: StrictMode runs effects twice in development.
  const returnedBank = useRef<ConnectingBank | null>(null);
  const firstRunRef = useRef(false);

  const ask = useCallback((next: AddDataAsk, event?: Opener) => {
    // Safari: on iOS, tapping a button does not focus it.
    openerRef.current = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    if (sheetRef.current) return sheetRef.current.answer(next);
    if (pending.current?.kind !== 'drop') pending.current = next;
    setWanted(true);
  }, []);
  const attach = useCallback((handle: SheetHandle | null) => {
    sheetRef.current = handle;
    const waiting = pending.current;
    if (!handle || !waiting) return;
    pending.current = null;
    handle.answer(waiting);
  }, []);

  const actions = useMemo(
    () => ({
      openMenu: (event?: Opener) => ask({kind: 'menu'}, event),
      openImport: (event?: Opener) => ask({kind: 'import'}, event),
      openImportFromAddress: () => ask({kind: 'import', fromAddress: true}),
      openConnect: (event?: Opener) => ask({kind: 'connect'}, event),
      showImport: (step: ImportStep, event?: Opener) => ask({kind: 'show', step}, event),
      connectReturned: (result: ConnectResult) => {
        const bank = takeConnectingBank() ?? returnedBank.current;
        returnedBank.current = bank;
        if (result === 'connected') {
          notice('Bank connection added', {id: 'bank-connection-success'});
          return;
        }
        ask({kind: 'returned', result, bank});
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
      sheetOpen: sheet.open,
      dropEnabled: !sheet.open && !sheet.busy,
      importOn,
      importSettled,
      awaitsImportAnswer,
      bankSync,
      isStarting,
    }),
    [actions, awaitsImportAnswer, bankSync, importOn, importSettled, isStarting, sheet],
  );

  return (
    <AddDataContext.Provider value={value}>
      {children}
      {wanted && (
        <Suspense fallback={null}>
          <AddDataSheet
            ref={attach}
            openerRef={openerRef}
            firstRunRef={firstRunRef}
            importOn={importOn}
            bankSync={bankSync}
            onConnect={connect}
            isStarting={isStarting}
            onState={setSheet}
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
