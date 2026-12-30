import {Dialog as BaseDialog} from '@base-ui/react/dialog';
import {
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import {useSpaceBelowView} from '@/hooks/use-height-above-keyboard';
import {cn} from '@/utils/cn';
import {canTakeFocusBack, hasFocusMovedOn} from '@/utils/is-shown';

import {Button} from './button';
import {ClosedFirst} from './closed-first';
import {FailureAboveButton, type FailureInPlace} from './gives-way';
import {FADES, SHADE, SLIDES_UP, useLeavesWhenRemoved} from './layer-motion';
import {ignoresNotices} from './notice';
import {ScrollArea} from './scroll-area';
import {useWide} from './use-wide';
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
  whyOff?: string;
  failure?: FailureInPlace;
  onConfirm: () => void;
  cancel?: string;
  cancelWhileBusy?: string;
  staysWhileBusy?: boolean;
  other?: OtherAction;
  returnTo?: () => HTMLElement | null;
  negative?: boolean;
};

const TAKES_FOCUS = 'input, select, textarea, button, a[href]';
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

export function Dialog(props: DialogProps) {
  const {open} = props;
  const [lastOpen, setLastOpen] = useState(props);
  if (open && lastOpen !== props) setLastOpen(props);
  const [canOpen, setCanOpen] = useState(false);
  return (
    <>
      <ClosedFirst onRendered={setCanOpen} />
      <Popup {...(open ? props : lastOpen)} open={open && canOpen} />
    </>
  );
}

function Popup({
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
  whyOff,
  failure,
  onConfirm,
  cancel = 'Cancel',
  cancelWhileBusy = cancel,
  staysWhileBusy = false,
  other,
  returnTo,
  negative = false,
}: DialogProps) {
  const wide = useWide();
  const leavesWhenRemoved = useLeavesWhenRemoved();
  const descriptionId = useId();
  const noteId = useId();
  const isOff = blocked || whyOff !== undefined;
  const working = busy || other?.busy === true;
  const locked = staysWhileBusy && working;
  const eitherLabel = (shown: string) => (
    <WidestLabel
      labels={[
        ...new Set(
          [cancel, cancelWhileBusy, confirm, busyLabel, whyOff, failure && 'Try again'].filter(
            (label) => label !== undefined,
          ),
        ),
      ]}
      className='justify-items-center'
    >
      {shown}
    </WidestLabel>
  );
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const shownFailure = eitherFailure(failure, other?.failure);
  const form = useRef<HTMLFormElement>(null);
  const returnFocus = () => {
    if (hasFocusMovedOn(form.current)) return false;
    const target = returnTo?.();
    return canTakeFocusBack(target) ? target : true;
  };
  const keyboard = useSpaceBelowView();
  const focusFromTheTop = (openedBy: string) => {
    const place =
      openedBy === 'touch'
        ? form.current?.closest<HTMLElement>('[data-layer]')
        : form.current?.querySelector<HTMLElement>(TAKES_FOCUS);
    place?.focus({preventScroll: true});
    return false;
  };
  return (
    <BaseDialog.Root open={open} onOpenChange={ignoresNotices(change)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={SHADE} />
        <BaseDialog.Popup
          ref={leavesWhenRemoved}
          style={{'--drawer-keyboard-inset': `${keyboard ?? 0}px`} as CSSProperties}
          role='alertdialog'
          aria-describedby={note === undefined ? descriptionId : `${descriptionId} ${noteId}`}
          data-layer='dialog'
          data-from-below={wide ? undefined : ''}
          initialFocus={focusFromTheTop}
          finalFocus={returnTo && returnFocus}
          className={cn(
            'fixed z-40 sheet-height grid grid-cols-1 grid-rows-[minmax(0,1fr)] bg-paper font-text text-ink shadow-float outline-none',
            'inset-x-0 bottom-0 rounded-t-sheet px-edge pt-6 pb-[max(env(safe-area-inset-bottom),var(--spacing-sheet-foot))]',
            'wide:inset-x-auto wide:dialog-middle wide:bottom-auto wide:left-1/2 wide:w-dialog wide:-translate-1/2 wide:rounded-popover wide:border wide:border-rule wide:p-6 wide:shadow-lift',
            'forced-edge',
            wide ? FADES : SLIDES_UP,
          )}
        >
          <ScrollArea label={title} className='-mx-edge min-h-0 wide:-mx-6'>
            <Question
              form={form}
              onConfirm={onConfirm}
              locked={working || isOff}
              keyboard={keyboard}
            >
              <BaseDialog.Title className='font-text text-sheet-title text-balance wrap-anywhere'>
                {title}
              </BaseDialog.Title>
              <div id={descriptionId} className='text-copy text-pretty text-ink-soft'>
                {detail}
              </div>
              {children && <div className='pt-2'>{children}</div>}
              {note !== undefined && (
                <div id={noteId} className='pt-2 text-copy text-pretty text-ink-soft'>
                  {note}
                </div>
              )}
              {shownFailure && <FailureAboveButton failure={shownFailure} />}
              <div
                data-layer-buttons
                className={cn(
                  'flex flex-wrap gap-2.5 *:min-w-fit *:flex-1',
                  !shownFailure && 'mt-4',
                )}
              >
                <BaseDialog.Close
                  render={
                    <Button variant='quiet' aria-disabled={locked || undefined}>
                      {eitherLabel(busy ? cancelWhileBusy : cancel)}
                    </Button>
                  }
                />
                <Button
                  type='submit'
                  variant={negative ? 'negative' : 'primary'}
                  busy={busy}
                  busyLabel={busyLabel}
                  failed={hasFailed(failure)}
                  whyOff={whyOff}
                  locked={blocked}
                  aria-disabled={working || blocked || undefined}
                >
                  {eitherLabel(confirm)}
                </Button>
              </div>
              {other && (
                <span data-layer-buttons className='flex'>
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
  form,
  onConfirm,
  locked,
  keyboard,
  children,
}: {
  form: RefObject<HTMLFormElement | null>;
  onConfirm: () => void;
  locked: boolean;
  keyboard: number | null;
  children: ReactNode;
}) {
  useEffect(() => {
    if (keyboard === null) return;
    form.current!.querySelector(':focus')?.scrollIntoView({block: 'nearest'});
  }, [form, keyboard]);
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
