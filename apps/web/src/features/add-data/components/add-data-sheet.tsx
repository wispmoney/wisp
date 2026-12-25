import {FileUp, Landmark} from 'lucide-react';
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import {Layer} from '@/components/core/layer';
import {LayerStep} from '@/components/core/layer-step';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {FileImportSteps} from '@/features/file-import/components/file-import-steps';
import {BUSY, isUnsettled, useFileImport} from '@/features/file-import/components/use-file-import';
import {useFailureReport} from '@/hooks/use-failure-report';
import {isShown} from '@/utils/is-shown';

import {CONNECT_START_FAILED, CONNECT_START_FAILED_TOAST} from '../api/use-connect-bank';
import type {AddDataAsk, SheetState} from '../use-add-data';
import {ConnectBankSteps} from './connect-bank-steps';
import type {ConnectStep, ConnectingBank} from './connect-steps';

type View = 'menu' | 'import' | 'connect';

const BANK_LIST: ConnectStep = {kind: 'bank'};

const shownAddDataButton = () =>
  [...document.querySelectorAll<HTMLElement>('[data-add-data]')].find(isShown) ?? null;

export type SheetHandle = {answer: (ask: AddDataAsk) => void};

export function AddDataSheet({
  ref,
  openerRef,
  firstRunRef,
  importOn,
  bankSync,
  onConnect,
  isStarting,
  onState,
}: {
  ref: Ref<SheetHandle>;
  openerRef: RefObject<HTMLElement | null>;
  firstRunRef: RefObject<boolean>;
  importOn: boolean;
  bankSync: boolean;
  onConnect: (bank: ConnectingBank) => Promise<void>;
  isStarting: boolean;
  onState: (state: SheetState) => void;
}) {
  const [view, setView] = useState<View>('import');
  const [fromMenu, setFromMenu] = useState(false);
  const showImportSteps = useCallback(() => {
    setView('import');
    setFromMenu(false);
  }, []);
  const onShow = useCallback(() => {
    openerRef.current = null;
    showImportSteps();
  }, [openerRef, showImportSteps]);
  const startsFirstRun = useCallback(() => firstRunRef.current, [firstRunRef]);
  const fileImport = useFileImport({onShow, startsFirstRun});
  const {open, setOpen, openNew, show, step, importDropped, firstRun} = fileImport;
  const [connectStep, setConnectStep] = useState<ConnectStep>(BANK_LIST);
  const [countryCode, setCountryCode] = useState<string>();
  const [bankSearch, setBankSearch] = useState('');

  const busy = BUSY.includes(step.kind);
  useEffect(() => onState({open, busy}), [busy, onState, open]);

  const startFailure = useFailureReport(CONNECT_START_FAILED, {
    toastId: 'bank-connection-start-failed',
    toast: CONNECT_START_FAILED_TOAST,
  });
  const {trackOpen} = startFailure;
  const importShown = importOn || !bankSync;
  const connectShowing = open && (view === 'connect' || (view === 'import' && !importShown));
  const connectShowedRef = useRef(false);
  useEffect(() => {
    if (connectShowedRef.current !== connectShowing) trackOpen(connectShowing);
    connectShowedRef.current = connectShowing;
  }, [connectShowing, trackOpen]);
  const changeConnectStep = useCallback(
    (next: ConnectStep) => {
      trackOpen(true);
      setConnectStep(next);
    },
    [trackOpen],
  );
  const connect = async (bank: ConnectingBank) => {
    const reportFailure = startFailure.attempt();
    try {
      await onConnect(bank);
    } catch (error) {
      reportFailure(error);
    }
  };

  const answer = useCallback(
    (ask: AddDataAsk) => {
      const openImport = () => {
        showImportSteps();
        openNew();
      };
      const openConnect = (next: ConnectStep = BANK_LIST) => {
        setView('connect');
        setFromMenu(false);
        setBankSearch('');
        changeConnectStep(next);
        setOpen(true);
      };
      switch (ask.kind) {
        case 'menu':
          if (!bankSync) return openImport();
          if (!importOn) return openConnect();
          if (isUnsettled(step)) return openImport();
          setView('menu');
          setFromMenu(true);
          setOpen(true);
          return;
        case 'import':
          return openImport();
        case 'connect':
          return openConnect();
        case 'show': {
          const from = openerRef.current;
          show(ask.step);
          openerRef.current = from;
          return;
        }
        case 'drop':
          return importDropped(ask.files);
        case 'returned':
          return openConnect({kind: 'returned', result: ask.result, bank: ask.bank});
      }
    },
    [
      bankSync,
      changeConnectStep,
      importDropped,
      importOn,
      openNew,
      openerRef,
      setOpen,
      show,
      showImportSteps,
      step,
    ],
  );
  useImperativeHandle(ref, () => ({answer}), [answer]);

  const startImport = () => {
    openNew();
    setView('import');
  };

  const viewBody = () => {
    if (view === 'menu')
      return (
        <AddDataMenu
          onImport={startImport}
          onConnect={() => {
            changeConnectStep(BANK_LIST);
            setBankSearch('');
            setView('connect');
          }}
        />
      );
    if (view === 'import' && importShown)
      return (
        <FileImportSteps
          controller={fileImport}
          onBack={fromMenu ? () => setView('menu') : undefined}
          firstRun={firstRun}
        />
      );
    return (
      <ConnectBankSteps
        step={connectStep}
        onStep={changeConnectStep}
        countryCode={countryCode}
        onCountryCode={setCountryCode}
        search={bankSearch}
        onSearch={setBankSearch}
        onBack={fromMenu ? () => setView('menu') : undefined}
        onConnect={(bank) => void connect(bank)}
        isStarting={isStarting}
        startFailure={startFailure.inPlace}
        onImportInstead={
          importOn
            ? () => {
                openNew();
                showImportSteps();
              }
            : undefined
        }
      />
    );
  };

  return (
    <Layer
      open={open}
      steps
      roomy={firstRun ? 'middle' : 'side'}
      opener={() => openerRef.current}
      returnTo={() => (openerRef.current?.isConnected ? openerRef.current : shownAddDataButton())}
      onClose={() => setOpen(false)}
    >
      {viewBody()}
    </Layer>
  );
}

function AddDataMenu({onImport, onConnect}: {onImport: () => void; onConnect: () => void}) {
  return (
    <LayerStep title='Add data'>
      <ul className='divide-y divide-rule'>
        <li>
          <Row
            look='wrapped'
            leading={<Mark icon={<FileUp />} />}
            title='Import a statement file'
            detail="A file you download from your bank's website"
            onClick={onImport}
          />
        </li>
        <li>
          <Row
            look='wrapped'
            leading={<Mark icon={<Landmark />} />}
            title='Connect a bank'
            detail='Its new transactions arrive by themselves'
            onClick={onConnect}
          />
        </li>
      </ul>
    </LayerStep>
  );
}
