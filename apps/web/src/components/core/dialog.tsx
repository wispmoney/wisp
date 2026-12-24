import {Dialog as BaseDialog} from '@base-ui/react/dialog';
import {type CSSProperties, type FormEvent, type ReactNode, useEffect, useId, useRef} from 'react';

import {useSpaceBelowView} from '@/hooks/use-height-above-keyboard';
import {cn} from '@/utils/cn';

import {Button} from './button';
import {type FailureInPlace, GivesWay} from './gives-way';
import {ignoresNotices} from './notice';
import {marksLayerOpen} from './page-marks';
import {ScrollArea} from './scroll-area';
import {WidestLabel} from './widest-label';

type OtherAction = {
  label: string;
  busyLabel: string;
  busy: boolean;
  failure?: FailureInPlace;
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
  onConfirm: () => void;
  cancel?: string;
  cancelWhileBusy?: string;
  staysWhileBusy?: boolean;
  other?: OtherAction;
  returnTo?: () => HTMLElement | null;
  negative?: boolean;
};

const hasFailed = (failure?: FailureInPlace) => failure && failure.text !== undefined;

function eitherFailure(
  first: FailureInPlace | undefined,
  second: FailureInPlace | undefined,
): FailureInPlace | undefined {
  if (!first || !second) return first ?? second;
  const [own, ...others] = first.room;
  const room = new Set([...others, ...second.room]);
  room.delete(own);
  return {text: first.text ?? second.text, room: [own, ...room]};
}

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
  const noteId = useId();
  const working = busy || other?.busy === true;
  const locked = staysWhileBusy && working;
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const shownFailure = eitherFailure(failure, other?.failure);
  const line = (words: ReactNode) =>
    shownFailure ? <FailingLine failure={shownFailure}>{words}</FailingLine> : words;
  const keyboard = useSpaceBelowView();
  return (
    <BaseDialog.Root open={open} onOpenChange={ignoresNotices(change)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
        <BaseDialog.Popup
          ref={marksLayerOpen}
          style={{'--drawer-keyboard-inset': `${keyboard ?? 0}px`} as CSSProperties}
          role='alertdialog'
          aria-describedby={note === undefined ? descriptionId : `${descriptionId} ${noteId}`}
          data-layer='dialog'
          finalFocus={returnTo && (() => returnTo() ?? true)}
          className={cn(
            'fixed z-40 sheet-height grid grid-cols-1 grid-rows-[minmax(0,1fr)] bg-paper font-text text-ink shadow-float outline-none',
            'inset-x-0 bottom-0 rounded-t-sheet px-edge pt-6 pb-[max(env(safe-area-inset-bottom),--spacing(3))]',
            'wide:inset-x-auto wide:dialog-middle wide:bottom-auto wide:left-1/2 wide:w-dialog wide:-translate-1/2 wide:rounded-popover wide:border wide:border-rule wide:p-6 wide:shadow-lift',
            'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0',
          )}
        >
          <ScrollArea label={title} className='-mx-edge min-h-0 wide:-mx-6'>
            <Question onConfirm={onConfirm} locked={working || blocked} keyboard={keyboard}>
              <BaseDialog.Title className='font-text text-sheet-title text-balance wrap-anywhere'>
                {title}
              </BaseDialog.Title>
              <div id={descriptionId} className='text-copy text-pretty text-ink-soft'>
                {note === undefined ? line(detail) : detail}
              </div>
              {children && <div className='pt-2'>{children}</div>}
              {note !== undefined && (
                <div id={noteId} className='pt-2 text-copy text-pretty text-ink-soft'>
                  {line(note)}
                </div>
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
                  failed={hasFailed(failure)}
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
                    failed={hasFailed(other.failure)}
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
  keyboard,
  children,
}: {
  onConfirm: () => void;
  locked: boolean;
  keyboard: number | null;
  children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (keyboard === null) return;
    form.current!.querySelector(':focus')?.scrollIntoView({block: 'nearest'});
  }, [keyboard]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!locked) onConfirm();
  };
  return (
    <form
      ref={form}
      noValidate
      onSubmit={submit}
      className='flex flex-col gap-2 px-edge pb-1 wide:px-6'
    >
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
