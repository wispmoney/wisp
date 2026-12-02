import {ChevronRight, FileUp, Landmark} from 'lucide-react';
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import {StepFrame} from '@/components/shared/step-frame';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogCornerClose,
} from '@/components/ui/responsive-dialog';
import {
  CONNECT_START_FAILED,
  CONNECT_START_FAILED_TOAST,
} from '@/features/accounts/api/use-connect-bank';
import {
  ConnectBankSteps,
  type ConnectStep,
  type ConnectingBank,
} from '@/features/banking/components/connect-bank-steps';
import {FileImportSteps} from '@/features/file-import/components/file-import-steps';
import {BUSY, isUnsettled, useFileImport} from '@/features/file-import/components/use-file-import';
import {IMPORT_TILE} from '@/features/file-import/utils/import-tile';
import {useFailureReport} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import type {AddDataAsk, SheetState} from '../use-add-data';

type View = 'menu' | 'import' | 'connect';

const BANK_LIST: ConnectStep = {kind: 'bank'};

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
  // Whether the open flow started from the ways in, so its first step can go back to them.
  const [fromMenu, setFromMenu] = useState(false);
  const showImportSteps = useCallback(() => {
    setView('import');
    setFromMenu(false);
  }, []);
  // A drop or a toast's View opens the import with no button to go back to.
  const onShow = useCallback(() => {
    openerRef.current = null;
    showImportSteps();
  }, [openerRef, showImportSteps]);
  const startsFirstRun = useCallback(() => firstRunRef.current, [firstRunRef]);
  const fileImport = useFileImport({onShow, startsFirstRun});
  const {open, setOpen, openNew, show, step, importDropped, firstRun} = fileImport;
  const [connectStep, setConnectStep] = useState<ConnectStep>(BANK_LIST);
  // The country the owner chose stays while the sheet closes and opens again.
  const [countryCode, setCountryCode] = useState<string>();

  const busy = BUSY.includes(step.kind);
  useEffect(() => onState({open, busy}), [busy, onState, open]);

  const startFailure = useFailureReport(CONNECT_START_FAILED, {
    toastId: 'bank-connection-start-failed',
    toast: CONNECT_START_FAILED_TOAST,
  });
  const {trackOpen} = startFailure;
  // An account without bank sync always has file import, so its sheet waits for the import list rather than
  // offering banks.
  const importShown = importOn || !bankSync;
  const connectShowing = open && (view === 'connect' || (view === 'import' && !importShown));
  // Changes only, never the first render: a bank return opens its step before the sheet has rendered it.
  const connectShowedRef = useRef(false);
  useEffect(() => {
    if (connectShowedRef.current !== connectShowing) trackOpen(connectShowing);
    connectShowedRef.current = connectShowing;
  }, [connectShowing, trackOpen]);
  // Every connect step counts as an opening of its own.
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
        changeConnectStep(next);
        setOpen(true);
      };
      switch (ask.kind) {
        case 'menu':
          // With import off or without bank sync there is one way in; an unsettled import is where the sheet was left.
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
          // Opened from a row's button, which focus goes back to; `onShow` forgets it for drops and toasts.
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

  return (
    // The first run keeps a centred dialog over the empty Home; everywhere else it is a side sheet.
    <ResponsiveDialog side={!firstRun} open={open} onOpenChange={setOpen}>
      <ResponsiveDialogContent
        dismiss='own'
        ownScroll
        data-testid='add-data-sheet'
        className={cn(
          'flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 md:w-full md:max-w-lg',
          firstRun ? 'md:max-h-[min(90dvh,--spacing(180))]' : 'md:h-full md:max-h-none',
        )}
        onCloseAutoFocus={(event) => {
          if (!openerRef.current?.isConnected) return;
          event.preventDefault();
          openerRef.current.focus();
        }}
      >
        {/* Centred on the title's row, which a phone sheet's drag handle pushes down. */}
        <ResponsiveDialogCornerClose label='Close' className='max-md:top-9' />
        {view === 'menu' ? (
          <AddDataMenu
            onImport={startImport}
            onConnect={() => {
              changeConnectStep(BANK_LIST);
              setView('connect');
            }}
          />
        ) : view === 'import' && importShown ? (
          <FileImportSteps
            controller={fileImport}
            onBack={fromMenu ? () => setView('menu') : undefined}
            firstRun={firstRun}
          />
        ) : (
          <ConnectBankSteps
            step={connectStep}
            onStep={changeConnectStep}
            countryCode={countryCode}
            onCountryCode={setCountryCode}
            onBack={fromMenu ? () => setView('menu') : undefined}
            onConnect={connect}
            isStarting={isStarting}
            startFailure={startFailure.failed ? CONNECT_START_FAILED : null}
            onImportInstead={
              importOn
                ? () => {
                    openNew();
                    showImportSteps();
                  }
                : undefined
            }
          />
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

const OPTION =
  'grid min-h-15 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

function AddDataMenu({onImport, onConnect}: {onImport: () => void; onConnect: () => void}) {
  const options = [
    {
      icon: FileUp,
      title: 'Import a statement file',
      line: "A file you download from your bank's website",
      onClick: onImport,
    },
    {
      icon: Landmark,
      title: 'Connect a bank',
      line: 'Its new transactions arrive by themselves',
      onClick: onConnect,
    },
  ];
  return (
    <StepFrame
      title='Add data'
      srDescription='Import a statement file or connect a bank.'
      body={
        <ul className='divide-y rounded-lg border'>
          {options.map((option) => (
            <li key={option.title}>
              <button type='button' className={OPTION} onClick={option.onClick}>
                <span aria-hidden='true' className={IMPORT_TILE}>
                  <option.icon strokeWidth={2} />
                </span>
                <span className='min-w-0'>
                  <span className='block text-body font-medium wrap-anywhere'>{option.title}</span>
                  <span className='block text-body-small text-muted-foreground'>{option.line}</span>
                </span>
                <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
              </button>
            </li>
          ))}
        </ul>
      }
    />
  );
}
