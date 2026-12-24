import {Dialog as BaseDialog} from '@base-ui/react/dialog';
import {type FormEvent, type ReactNode, useEffect, useId, useRef} from 'react';

import {cn} from '@/utils/cn';

import {Button} from './button';
import {type FailureInPlace, GivesWay} from './gives-way';
import {marksLayerOpen} from './page-marks';
import {ScrollArea} from './scroll-area';
import {WidestLabel} from './widest-label';

type OtherAction = {
  label: string;
  busyLabel: string;
  busy: boolean;
  failed: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  detail: ReactNode;
  children?: ReactNode;
  note?: ReactNode;
  confirm: string;
  busy?: boolean;
  busyLabel?: string;
  blocked?: boolean;
  failure?: FailureInPlace;
  onConfirm: () => unknown;
  cancel?: string;
  cancelWhileBusy?: string;
  staysWhileBusy?: boolean;
  other?: OtherAction;
  returnTo?: () => HTMLElement | null;
  negative?: boolean;
};

export function Dialog({
  open,
  onOpenChange,
  title,
  detail,
  children,
  note,
  confirm,
  busy = false,
  busyLabel,
  blocked = false,
  failure,
  onConfirm,
  cancel = 'Cancel',
  cancelWhileBusy = cancel,
  staysWhileBusy = false,
  other,
  returnTo,
  negative = false,
}: DialogProps) {
  const descriptionId = useId();
  const working = busy || other?.busy === true;
  const locked = staysWhileBusy && working;
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const line = (words: ReactNode) =>
    failure ? <FailingLine failure={failure}>{words}</FailingLine> : words;
  const hasFailed = failure?.text !== undefined;
  return (
    <BaseDialog.Root open={open} onOpenChange={change}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 data-starting-style:opacity-0' />
        <BaseDialog.Popup
          ref={marksLayerOpen}
          role='alertdialog'
          aria-describedby={descriptionId}
          data-layer='dialog'
          finalFocus={returnTo && (() => returnTo() ?? true)}
          className={cn(
            'fixed z-40 sheet-height grid grid-rows-[minmax(0,1fr)] bg-paper font-text text-ink shadow-float outline-none',
            'inset-x-0 bottom-0 rounded-t-sheet px-edge pt-6 pb-[max(env(safe-area-inset-bottom),--spacing(3))]',
            'wide:inset-x-auto wide:top-1/2 wide:bottom-auto wide:left-1/2 wide:w-dialog wide:-translate-1/2 wide:rounded-popover wide:border wide:border-rule wide:p-6 wide:shadow-lift',
            'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 data-starting-style:opacity-0',
          )}
        >
          <ScrollArea label={title} className='-mx-edge min-h-0 wide:-mx-6'>
            <Question onConfirm={onConfirm} locked={working || blocked}>
              <BaseDialog.Title className='font-text text-sheet-title text-balance wrap-anywhere'>
                {title}
              </BaseDialog.Title>
              <div id={descriptionId} className='text-copy text-pretty text-ink-soft'>
                {note === undefined ? line(detail) : detail}
              </div>
              {children && <div className='pt-2'>{children}</div>}
              {note !== undefined && (
                <div className='pt-2 text-copy text-pretty text-ink-soft'>{line(note)}</div>
              )}
              <div className='mt-4 flex items-center gap-5'>
                <BaseDialog.Close
                  render={
                    <Button variant='text' aria-disabled={locked || undefined}>
                      <WidestLabel labels={[...new Set([cancel, cancelWhileBusy])]}>
                        {busy ? cancelWhileBusy : cancel}
                      </WidestLabel>
                    </Button>
                  }
                />
                <Button
                  type='submit'
                  variant={negative ? 'negative' : 'primary'}
                  busy={busy}
                  busyLabel={busyLabel}
                  failed={failure && hasFailed && !other?.failed}
                  disabled={blocked}
                  aria-disabled={working || undefined}
                >
                  {confirm}
                </Button>
              </div>
              {other && (
                <span className='flex'>
                  <Button
                    variant='text'
                    busy={other.busy}
                    busyLabel={other.busyLabel}
                    failed={hasFailed && other.failed}
                    disabled={other.disabled}
                    aria-disabled={working || undefined}
                    onClick={() => !working && other.onSelect()}
                  >
                    {other.label}
                  </Button>
                </span>
              )}
            </Question>
          </ScrollArea>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

function Question({
  onConfirm,
  locked,
  children,
}: {
  onConfirm: () => unknown;
  locked: boolean;
  children: ReactNode;
}) {
  const sending = useRef(false);
  const send = async () => {
    if (locked || sending.current) return;
    sending.current = true;
    try {
      await onConfirm();
    } finally {
      sending.current = false;
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    void send();
  };
  return (
    <form noValidate onSubmit={submit} className='flex flex-col gap-2 px-edge pb-1 wide:px-6'>
      {children}
    </form>
  );
}

function FailingLine({failure, children}: {failure: FailureInPlace; children: ReactNode}) {
  const line = useRef<HTMLSpanElement>(null);
  const {text} = failure;
  useEffect(() => {
    if (text !== undefined) line.current!.scrollIntoView({block: 'nearest'});
  }, [text]);
  return (
    <span ref={line} className='block'>
      <GivesWay failure={failure} className='items-start'>
        {children}
      </GivesWay>
    </span>
  );
}
