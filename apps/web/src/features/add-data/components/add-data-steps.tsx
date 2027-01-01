import {useNavigate, useRouter} from '@tanstack/react-router';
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

import {notice} from '@/components/core/notice';
import {StepFrame} from '@/components/core/step-page';
import {DemoLine} from '@/components/shared/demo-line';
import {PageMovement} from '@/components/shared/layout/page-movement';
import {NO_SEARCH} from '@/features/banking/utils/bank-search';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useIsTellingBank} from '@/features/file-import/api/use-bank-request';
import {FileImportSteps} from '@/features/file-import/components/file-import-steps';
import {type ImportPlace, useFileImport} from '@/features/file-import/components/use-file-import';
import {BUSY} from '@/features/file-import/utils/import-step';
import {addressKey} from '@/features/file-import/utils/step-address';
import {
  useCurrentAccountId,
  useIsDemo,
  useIsInSetup,
  useLockedInDemo,
  useStatementBankId,
} from '@/hooks/use-current-account';
import {useFailureReport} from '@/hooks/use-failure-report';
import {SetupVisit, useSaveSetup} from '@/hooks/use-first-setup';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {type ConnectingBank, type Origin, connectingBank} from '@/utils/connecting-bank';
import {keepFirstHome} from '@/utils/first-home';
import {entryKey} from '@/utils/page-scroller';
import {placeName} from '@/utils/place-name';

import {
  CONNECT_START_FAILED,
  CONNECT_START_FAILED_TOAST,
  RECONNECT_START_FAILED,
  RECONNECT_START_FAILED_TOAST,
} from '../api/use-connect-bank';
import {useFollowedAddress, useStepsAddress} from '../hooks/use-steps-address';
import type {AddDataAsk, ConnectResult, StepsState} from '../use-add-data';
import {type AddDataSearch, isImportAddress} from '../utils/add-data-address';
import {SKIP_SETUP} from '../utils/first-setup-copy';
import {returnedWords} from '../utils/returned-words';
import {BankConnected} from './bank-connected';
import {BankSyncNeedsRealAccount, ConfirmConnect, NoBankSync, NotConnected} from './connect-steps';
import {FindBank} from './find-bank';
import {ImportHistory} from './import-history';
import {StartPage} from './start-page';
import {YourData} from './your-data';

export type StepsHandle = {answer: (ask: AddDataAsk) => void};

const RECONNECTING = {said: RECONNECT_START_FAILED, away: RECONNECT_START_FAILED_TOAST};
const START: AddDataSearch = {};
const AT_HOME = {index: null, href: '/'};
const BANKS = addressKey({step: 'bank'});
const CONNECT_STEPS: readonly unknown[] = ['connect', 'returned'];
const BANK_SYNC_STEPS: readonly unknown[] = ['find', ...CONNECT_STEPS];

function tellReturned(result: ConnectResult, bank: ConnectingBank | null) {
  const {title, text} = returnedWords(result, bank);
  const tell = result === 'connected' ? notice : notice.failure;
  tell(title, {description: text, id: 'bank-connection-returned'});
}

export function AddDataSteps({
  ref,
  firstRunRef,
  importOn,
  isImportOff,
  awaitsImportAnswer,
  bankSync,
  onConnect,
  isStarting,
  onState,
}: {
  ref: Ref<StepsHandle>;
  firstRunRef: RefObject<boolean>;
  importOn: boolean;
  isImportOff: boolean;
  awaitsImportAnswer: boolean;
  bankSync: boolean;
  onConnect: (bank: ConnectingBank, from: Origin | null) => Promise<void>;
  isStarting: boolean;
  onState: (state: StepsState) => void;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const accountId = useCurrentAccountId();
  const isAccountInSetup = useIsInSetup();
  const isDemo = useIsDemo();
  const isBankSyncLocked = useLockedInDemo('POST /bank-connections/authorize');
  const statementBankId = useStatementBankId();
  const {mutate: saveSetup, isPending: isSkipping} = useSaveSetup();
  const leavesAfterSkip = useRef(false);
  const imports = useBankImports();
  const importFailure = useHeldFailure(imports);
  const isTellingBank = useIsTellingBank();
  const [bankSearch, setBankSearch] = useState(NO_SEARCH);
  const [lastCountry, setLastCountry] = useState<string>();
  const {search, position, before, from, go, close, startedAsFirstRun, moves} =
    useStepsAddress(firstRunRef);
  const isOpen = search !== undefined;
  const [visit, setVisit] = useState({isOpen: false, isSetup: false});
  if (visit.isOpen !== isOpen) setVisit({isOpen, isSetup: isAccountInSetup});
  const isInSetup = visit.isOpen === isOpen ? visit.isSetup : isAccountInSetup;

  const importPlace = useMemo<ImportPlace>(
    () => ({
      show: go,
      close,
      missing: () => go(START, {replace: true, returns: true}),
      isFirstRun: () => isInSetup || startedAsFirstRun(),
    }),
    [close, go, isInSetup, startedAsFirstRun],
  );
  const fileImport = useFileImport(importPlace);
  const {setOpen, openNew, goOn, show, current, importDropped, follow} = fileImport;

  const startFailure = useFailureReport([CONNECT_START_FAILED, RECONNECT_START_FAILED], {
    toastId: 'bank-connection-start-failed',
    toast: CONNECT_START_FAILED_TOAST,
  });
  const {trackOpen} = startFailure;
  const isConnecting = CONNECT_STEPS.includes(search?.step);
  useEffect(() => {
    trackOpen(isConnecting);
    return () => trackOpen(false);
  }, [isConnecting, search?.bank, trackOpen]);
  const connect = async (bank: ConnectingBank, failed?: typeof RECONNECTING) => {
    const reportFailure = startFailure.attempt();
    try {
      await onConnect(bank, isInSetup ? {...(from ?? AT_HOME), firstRun: true} : from);
    } catch (error) {
      reportFailure(error, failed);
    }
  };

  useFollowedAddress(moves, {
    onTraversed: (to) => {
      if (isImportAddress(to)) follow(to);
      else setOpen(false);
    },
    onLeft: () => setOpen(false),
  });

  const showsImport = search !== undefined && isImportAddress(search);
  const showsHistory = search?.step === 'history';
  useEffect(() => {
    if (isImportOff && (showsImport || showsHistory)) close();
  }, [close, isImportOff, showsHistory, showsImport]);

  const busy = BUSY.includes(current.kind);
  useEffect(() => onState({open: isOpen, busy}), [busy, onState, isOpen]);

  const openConnect = useCallback(() => {
    setBankSearch(NO_SEARCH);
    go({step: 'find'});
  }, [go]);

  const answer = useCallback(
    (ask: AddDataAsk) => {
      switch (ask.kind) {
        case 'menu':
          return go(START);
        case 'history':
          return go({step: 'history'});
        case 'import':
          return openNew({bankId: ask.bankId});
        case 'connect':
          return bankSync && connectingBank(accountId) ? go(START) : openConnect();
        case 'show':
          return show(ask.step);
        case 'drop':
          return importDropped(ask.files);
        case 'returned': {
          const {bank, from: origin = null} = ask.connecting ?? {};
          if (ask.result === 'connected' && origin?.firstRun && accountId) keepFirstHome(accountId);
          if (entryKey(router.state.location) !== ask.entry)
            return tellReturned(ask.result, bank ?? null);
          return go(
            {step: 'returned', result: ask.result, bank: bank?.name, country: bank?.country},
            {replace: true, from: origin},
          );
        }
      }
    },
    [accountId, bankSync, go, importDropped, openConnect, openNew, router, show],
  );
  useImperativeHandle(ref, () => ({answer}), [answer]);

  if (!search) return null;

  const originName = from ? placeName(from.href) : 'Home';
  const importInstead = importOn ? () => openNew({startsOver: true}) : undefined;
  const pickBank = () => go({step: 'find', country: search.country}, {returns: true});
  const starting = {
    isStarting,
    failed: startFailure.failed,
    failure: startFailure.inPlace,
  };
  const bank = search.bank && search.country ? {name: search.bank, country: search.country} : null;
  const importState = () => {
    if (importOn) return 'on';
    if (awaitsImportAnswer) return 'waiting';
    return isImportOff ? 'off' : 'unknown';
  };

  const shownStep = () => {
    if (isImportAddress(search))
      return (
        <FileImportSteps
          controller={fileImport}
          followsBanks={before === BANKS}
          originName={originName}
        />
      );
    if (search.step === 'history')
      return (
        <ImportHistory
          onImport={importInstead}
          onOpen={(summary) => show({kind: 'summary', summary})}
        />
      );
    if (isBankSyncLocked && BANK_SYNC_STEPS.includes(search.step))
      return <BankSyncNeedsRealAccount />;
    if (!bankSync && BANK_SYNC_STEPS.includes(search.step))
      return (
        <NoBankSync
          onImport={importOn ? () => openNew() : undefined}
          awaitsImportAnswer={awaitsImportAnswer}
        />
      );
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
          awaitsImportAnswer={awaitsImportAnswer}
        />
      );
    if (search.result === 'connected' && search.step === 'returned')
      return (
        <BankConnected
          bank={bank}
          originName={originName}
          onDone={close}
          onReconnect={(ended) => void connect(ended, RECONNECTING)}
          {...starting}
        />
      );
    if (search.step === 'returned' && search.result && search.result !== 'connected')
      return (
        <NotConnected
          bank={bank}
          result={search.result}
          onRetry={() => bank && void connect(bank)}
          onPickBank={pickBank}
          onImportInstead={importInstead}
          awaitsImportAnswer={awaitsImportAnswer}
          {...starting}
        />
      );
    const left = connectingBank(accountId)?.bank;
    return (
      <StartPage
        importStep={current}
        importState={importState()}
        importFailure={importFailure}
        hasImports={(imports.data?.length ?? 0) > 0}
        isInSetup={isInSetup}
        statementBankId={statementBankId}
        leftBank={bankSync && left ? left.name : null}
        onContinue={goOn}
        onBankFile={(bankId) => openNew({startsOver: true, bankId})}
        onResume={() => left && go({step: 'connect', bank: left.name, country: left.country})}
        onConnect={openConnect}
        onImport={() => openNew({startsOver: true})}
        onHistory={() => go({step: 'history'})}
      />
    );
  };

  const back =
    search.step === 'change' && before !== addressKey({...search, step: 'columns'})
      ? fileImport.checkColumns
      : before !== null && (() => router.history.back());

  const skipSetup = () => {
    const skippedAt = entryKey(router.state.location);
    leavesAfterSkip.current = true;
    saveSetup(
      {setupDone: true},
      {
        onSettled: () => {
          if (leavesAfterSkip.current && entryKey(router.state.location) === skippedAt) close();
        },
      },
    );
  };
  const isSetupStart = isInSetup && search.step === undefined;

  const {step} = fileImport;
  return (
    <SetupVisit value={isInSetup}>
      <p role='status' className='sr-only'>
        {showsImport && step.kind === 'summary' && step.said}
      </p>
      <YourData onOpen={() => (leavesAfterSkip.current = false)}>
        {(yourData) => (
          <StepFrame
            above={isDemo && <DemoLine place='strip' />}
            label='Add data'
            step={addressKey(search.step === 'importing' ? {...search, step: 'check'} : search)}
            place={position}
            leave={back ? {label: 'Back', onLeave: back} : {label: originName, onLeave: close}}
            skip={
              isSetupStart ? {label: SKIP_SETUP, onSkip: skipSetup, busy: isSkipping} : undefined
            }
            onClose={back ? close : undefined}
            locked={isStarting || isTellingBank}
            quiet={search.step !== 'rows' && yourData}
          >
            <PageMovement className='flex flex-1 flex-col'>{shownStep()}</PageMovement>
          </StepFrame>
        )}
      </YourData>
    </SetupVisit>
  );
}
