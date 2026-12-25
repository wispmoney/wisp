import {useNavigate} from '@tanstack/react-router';
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import {StepFrame} from '@/components/core/step-page';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {FileImportSteps} from '@/features/file-import/components/file-import-steps';
import {
  BUSY,
  type ImportPlace,
  useFileImport,
} from '@/features/file-import/components/use-file-import';
import {addressKey, importAddress} from '@/features/file-import/utils/step-address';
import {useFailureReport} from '@/hooks/use-failure-report';

import {
  CONNECT_START_FAILED,
  CONNECT_START_FAILED_TOAST,
  connectingBank,
} from '../api/use-connect-bank';
import type {AddDataAsk, ConnectingBank, Origin, StepsState} from '../use-add-data';
import {useStepsAddress} from '../use-steps-address';
import {type AddDataSearch, isImportAddress, placeName} from '../utils/add-data-address';
import {BankConnected} from './bank-connected';
import {ConfirmConnect, NotConnected, SyncUnavailable} from './connect-steps';
import {FindBank} from './find-bank';
import {ImportHistory} from './import-history';
import {StartPage} from './start-page';
import {YourData} from './your-data';

export type StepsHandle = {answer: (ask: AddDataAsk) => void};

const START: AddDataSearch = {};
const CONNECT_STEPS: readonly unknown[] = ['connect', 'returned'];

export function AddDataSteps({
  ref,
  firstRunRef,
  importOn,
  importSettled,
  awaitsImportAnswer,
  bankSync,
  onConnect,
  isStarting,
  onState,
}: {
  ref: Ref<StepsHandle>;
  firstRunRef: RefObject<boolean>;
  importOn: boolean;
  importSettled: boolean;
  awaitsImportAnswer: boolean;
  bankSync: boolean;
  onConnect: (bank: ConnectingBank, from: Origin | null) => Promise<void>;
  isStarting: boolean;
  onState: (state: StepsState) => void;
}) {
  const navigate = useNavigate();
  const imports = useBankImports();
  const [bankSearch, setBankSearch] = useState('');
  const [lastCountry, setLastCountry] = useState<string>();
  const followRef = useRef<{traversed: (search: AddDataSearch) => void; left: () => void}>(null);
  const {search, before, from, go, close, startedAsFirstRun} = useStepsAddress({
    isFirstRun: firstRunRef,
    onTraversed: (to) => followRef.current?.traversed(to),
    onLeft: () => followRef.current?.left(),
  });

  const importPlace = useMemo<ImportPlace>(
    () => ({
      show: go,
      close,
      missing: () => go(START, {replace: true}),
      isFirstRun: startedAsFirstRun,
    }),
    [close, go, startedAsFirstRun],
  );
  const fileImport = useFileImport(importPlace);
  const {setOpen, openNew, show, step, importDropped, resume, bankId} = fileImport;

  const startFailure = useFailureReport(CONNECT_START_FAILED, {
    toastId: 'bank-connection-start-failed',
    toast: CONNECT_START_FAILED_TOAST,
  });
  const {trackOpen} = startFailure;
  const isConnecting = CONNECT_STEPS.includes(search?.step);
  useEffect(() => {
    trackOpen(isConnecting);
    return () => trackOpen(false);
  }, [isConnecting, search?.bank, trackOpen]);
  const connect = async (bank: ConnectingBank) => {
    const reportFailure = startFailure.attempt();
    try {
      await onConnect(bank, from);
    } catch (error) {
      reportFailure(error);
    }
  };

  const follow = {
    traversed: (to: AddDataSearch) => {
      const showsImport = isImportAddress(to);
      setOpen(showsImport);
      if (showsImport && addressKey(to) !== addressKey(importAddress(step, bankId))) resume(to);
    },
    left: () => setOpen(false),
  };
  useEffect(() => {
    followRef.current = follow;
  });

  const isOpen = search !== undefined;
  const isImportOff = importSettled && !importOn;
  const showsImport = search !== undefined && isImportAddress(search);
  useEffect(() => {
    if (showsImport && isImportOff) close();
  }, [close, isImportOff, showsImport]);

  const busy = BUSY.includes(step.kind);
  useEffect(() => onState({open: isOpen, busy}), [busy, onState, isOpen]);

  const answer = useCallback(
    (ask: AddDataAsk) => {
      switch (ask.kind) {
        case 'menu':
          return go(START);
        case 'import':
          return openNew();
        case 'connect':
          setBankSearch('');
          return go({step: bankSync ? 'find' : 'unavailable'});
        case 'show':
          return show(ask.step);
        case 'drop':
          return importDropped(ask.files);
        case 'returned': {
          const {bank, from: origin = null} = ask.connecting ?? {};
          return go(
            {step: 'returned', result: ask.result, bank: bank?.name, country: bank?.country},
            {replace: true, from: origin},
          );
        }
      }
    },
    [bankSync, go, importDropped, openNew, show],
  );
  useImperativeHandle(ref, () => ({answer}), [answer]);

  if (!search) return null;

  const place = from ? placeName(from.href) : 'Home';
  const importInstead = importOn ? () => openNew({keepsFailure: false}) : undefined;
  const pickBank = () => go({step: 'find', country: search.country});
  const starting = {
    isStarting,
    failed: startFailure.failed,
    failure: startFailure.inPlace,
  };
  const bank = search.bank && search.country ? {name: search.bank, country: search.country} : null;
  const importState = () => {
    if (importOn) return 'on';
    return awaitsImportAnswer ? 'waiting' : 'off';
  };

  const shownStep = () => {
    if (isImportAddress(search)) return <FileImportSteps controller={fileImport} />;
    if (search.step === 'history')
      return (
        <ImportHistory
          onImport={importInstead}
          onOpen={(summary) => show({kind: 'summary', summary})}
        />
      );
    if (search.step === 'unavailable' || (search.step && !bankSync))
      return <SyncUnavailable onImport={importInstead} />;
    if (search.step === 'connect' && bank)
      return <ConfirmConnect bank={bank} onContinue={() => void connect(bank)} {...starting} />;
    if (search.step === 'find' || search.step === 'connect')
      return (
        <FindBank
          country={search.country ?? lastCountry}
          onCountry={(country) => {
            setLastCountry(country);
            void navigate({
              to: '.',
              search: (previous) => ({...previous, country}),
              state: true,
              replace: true,
              resetScroll: false,
            });
          }}
          search={bankSearch}
          onSearch={setBankSearch}
          onPick={({name, country}) => go({step: 'connect', bank: name, country})}
          onImportInstead={importInstead}
        />
      );
    if (search.result === 'connected' && search.step === 'returned')
      return <BankConnected bank={bank} place={place} onDone={close} />;
    if (search.step === 'returned' && search.result && search.result !== 'connected')
      return (
        <NotConnected
          bank={bank}
          result={search.result}
          onRetry={() => bank && void connect(bank)}
          onPickBank={pickBank}
          onImportInstead={importInstead}
          {...starting}
        />
      );
    const left = connectingBank()?.bank;
    return (
      <StartPage
        importStep={step}
        importState={importState()}
        hasImports={(imports.data?.length ?? 0) > 0}
        leftBank={bankSync && left ? left.name : null}
        onContinue={() => show(step)}
        onResume={() => left && go({step: 'connect', bank: left.name, country: left.country})}
        onConnect={() => {
          setBankSearch('');
          go({step: bankSync ? 'find' : 'unavailable'});
        }}
        onImport={() => openNew({keepsFailure: false})}
        onHistory={() => go({step: 'history'})}
      />
    );
  };

  return (
    <StepFrame
      label='Add data'
      step={addressKey(search)}
      leave={
        before === null
          ? {label: place, onLeave: close}
          : {label: 'Back', onLeave: () => window.history.back()}
      }
      onClose={before === null ? undefined : close}
      locked={isStarting}
      quiet={<YourData />}
    >
      {shownStep()}
    </StepFrame>
  );
}
