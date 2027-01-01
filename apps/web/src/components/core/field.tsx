import {Eye, EyeOff, Search, X} from 'lucide-react';
import {
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  cloneElement,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {flushSync} from 'react-dom';

import {useCopy} from '@/hooks/use-copy';
import {cn} from '@/utils/cn';
import {isComposing} from '@/utils/is-composing';
import {authenticatorCode, backupCode} from '@/utils/login-code';

import {Button} from './button';
import {CopyButton, type CopyState} from './copy-button';
import {copyFailure} from './copy-failure';
import {type FailureInPlace, FailureWidth, FailureWords, GivesWay} from './gives-way';
import {IconButton} from './icon-button';
import {Tooltip} from './tooltip';
import {useMeasured, widthOf} from './use-measured';

export const FIELD_LOOK =
  'rounded-field ground-surface px-3 forced-colors:border forced-colors:border-forced-edge';
const FIELD_BOX = cn(
  FIELD_LOOK,
  'focus-inside field-ring field-filled flex min-h-field w-full items-center gap-2.5 font-text text-ink-quiet has-disabled:opacity-50 [&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);
const FIELD_LARGE =
  '[--color-surface:var(--color-paper)] inset-ring inset-ring-field-edge wide:[--spacing-field:var(--spacing-field-large)]';
const FIELD_INPUT =
  'h-field min-w-0 flex-1 bg-transparent text-field text-ink text-ellipsis outline-none placeholder:text-ink-quiet [&::-webkit-search-cancel-button]:appearance-none';

const focusInput = (event: MouseEvent<HTMLElement>) => {
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  event.currentTarget.querySelector('input')?.focus();
};

type InputProps = Omit<ComponentProps<'input'>, 'className' | 'size'>;

export type FieldWords = {
  label: string;
  labelAction?: ReactNode;
  hint?: ReactNode;
  hintBeside?: string;
  failure?: FailureInPlace | {text: string | undefined; room?: undefined};
};

type FieldFrameProps = FieldWords & {
  name: (label: ReactNode) => ReactNode;
  lineId: string;
  after?: ReactNode;
  children: ReactNode;
};

const Width = ({words}: {words: string}) => (
  <span
    data-words={words}
    className='absolute whitespace-nowrap after:content-[attr(data-words)]'
  />
);

const LABEL = 'min-w-0 pb-1.5';
const UNDER = 'pt-1.5 text-detail text-pretty text-ink-quiet';

type Beside = {label: string; beside: ReactNode; text: string | undefined};

function useFitsBeside({label, beside, text}: Beside) {
  const row = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState({beside: true, failure: true});
  useMeasured(
    row,
    beside === undefined ? null : [label, text, fits.beside].join('\n'),
    (element) => {
      const copies = [...element.querySelector('[data-copies]')!.children];
      const action = element.parentElement!.querySelector('[data-beside]');
      return action ? [...copies.slice(0, 1), action, ...copies.slice(1)] : copies;
    },
    (element, parts) => {
      const [name = 0, other = 0, failure = 0] = parts.map(widthOf);
      const room = widthOf(element);
      const taken = other + parseFloat(getComputedStyle(element).columnGap);
      const hasRoom = name + taken <= room;
      const failureFits = failure + (hasRoom ? taken : 0) <= room;
      if (hasRoom !== fits.beside || failureFits !== fits.failure)
        setFits({beside: hasRoom, failure: failureFits});
    },
  );
  return {row, fits};
}

export function FieldFrame({
  label,
  labelAction,
  hint: hintBelow,
  hintBeside,
  failure,
  name,
  lineId,
  after,
  children,
}: FieldFrameProps) {
  const text = failure?.text;
  const failed = text !== undefined;
  const line = failure?.room ? failure : {text, growsInForm: true as const};
  const beside = labelAction ?? hintBeside;
  const {row, fits} = useFitsBeside({label, beside, text});
  const hint = hintBelow ?? (fits.beside ? undefined : hintBeside);
  const isUnder = labelAction !== undefined && failed && !fits.failure;
  const hintId = failed ? undefined : lineId;
  const labelLine =
    hintBeside !== undefined && fits.beside ? (
      <span className='flex items-end justify-between gap-x-3'>
        {name(label)}
        <span id={hintId} aria-hidden={failed || undefined}>
          {hintBeside}
        </span>
      </span>
    ) : (
      name(label)
    );
  const shownLabel =
    failure && hint === undefined ? (
      <GivesWay
        failure={isUnder ? {text: undefined, growsInForm: true} : line}
        id={failed && !isUnder ? lineId : undefined}
        className='items-end'
      >
        {labelLine}
      </GivesWay>
    ) : (
      labelLine
    );
  const action = labelAction !== undefined && (
    <span
      data-beside
      className={cn('ml-auto flex shrink-0 items-end', fits.beside && 'h-label-row')}
    >
      {labelAction}
    </span>
  );
  return (
    <div data-failed={failed || undefined} className='flex flex-col font-text'>
      <div
        ref={row}
        data-failed={failed || undefined}
        className='relative flex items-end gap-x-3 text-field-label text-ink-quiet'
      >
        <span className={cn(LABEL, labelAction === undefined ? 'flex-1' : 'max-w-full')}>
          {shownLabel}
        </span>
        {fits.beside && action}
        {beside !== undefined && (
          <span data-copies aria-hidden className='invisible absolute inset-0 overflow-hidden'>
            <Width words={label} />
            {labelAction === undefined && <Width words={hintBeside!} />}
            {failed && <FailureWidth text={text} />}
          </span>
        )}
      </div>
      {children}
      {!fits.beside && action}
      {labelAction !== undefined && (
        <span
          role='alert'
          id={isUnder ? lineId : undefined}
          className={cn(isUnder && [UNDER, 'text-negative [&_svg]:icon-stroke'])}
        >
          {isUnder && <FailureWords text={text} />}
        </span>
      )}
      {hint !== undefined && (
        <span className={UNDER}>
          {failure ? (
            <GivesWay failure={line} id={failed ? lineId : undefined}>
              <span id={hintId} aria-hidden={failed || undefined}>
                {hint}
              </span>
            </GivesWay>
          ) : (
            <span id={lineId}>{hint}</span>
          )}
        </span>
      )}
      {after}
    </div>
  );
}

type FieldInput = InputProps & {
  busy?: boolean;
  refused?: boolean;
};

function useRefusedInput(
  ref: InputProps['ref'],
  {refused = false, busy = false}: Pick<FieldInput, 'refused' | 'busy'>,
) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!, []);
  useEffect(() => {
    if (!refused || busy) return;
    input.current!.focus();
    input.current!.select();
  }, [refused, busy]);
  return input;
}

type InputFieldProps = FieldInput &
  FieldWords & {
    look?: string;
    end?: ReactNode;
    endId?: string;
    after?: ReactNode;
    action?: ReactNode;
  };

function InputField({
  label,
  labelAction,
  hint,
  hintBeside,
  failure,
  busy = false,
  refused,
  look,
  end,
  endId,
  after,
  action,
  id: givenId,
  ref,
  readOnly,
  ...props
}: InputFieldProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const lineId = `${ownId}-line`;
  const labelId = `${ownId}-label`;
  const input = useRefusedInput(ref, {refused, busy});
  const failed = failure?.text !== undefined;
  const box = (
    <span data-field className={FIELD_BOX} onMouseDown={focusInput}>
      <input
        id={id}
        ref={input}
        readOnly={busy || readOnly}
        aria-invalid={failed || undefined}
        aria-labelledby={endId && `${labelId} ${endId}`}
        aria-describedby={failed || (hint ?? hintBeside) !== undefined ? lineId : undefined}
        className={cn(FIELD_INPUT, look)}
        {...props}
      />
      {end}
    </span>
  );
  return (
    <FieldFrame
      {...{label, labelAction, hint, hintBeside, failure, lineId, after}}
      name={(text) => (
        <label id={labelId} htmlFor={id} className='block'>
          {text}
        </label>
      )}
    >
      {action ? (
        <span className='flex flex-wrap items-start gap-2.5'>
          <span className='min-w-0 flex-[1_1_var(--spacing-beside-action)]'>{box}</span>
          {action}
        </span>
      ) : (
        box
      )}
    </FieldFrame>
  );
}

type TextFieldProps = FieldInput & FieldWords;

export const TextField = (props: TextFieldProps) => <InputField {...props} />;

const LAST_FOUR_DIGIT_DAY = '9999-12-31';

export function DateField(props: Omit<TextFieldProps, 'type'>) {
  return <TextField type='date' max={LAST_FOUR_DIGIT_DAY} {...props} />;
}

type PasswordFieldProps = Omit<
  TextFieldProps,
  'type' | 'autoComplete' | 'autoCapitalize' | 'autoCorrect' | 'spellCheck'
> & {autoComplete: 'current-password' | 'new-password'};

export function PasswordField({busy = false, disabled, ...props}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const action = visible ? 'Hide password' : 'Show password';
  return (
    <InputField
      type={visible ? 'text' : 'password'}
      autoCapitalize='none'
      autoCorrect='off'
      spellCheck={false}
      busy={busy}
      disabled={disabled}
      end={
        <span className='-mr-2 flex shrink-0'>
          <Tooltip label={action}>
            <IconButton
              variant='field'
              label={action}
              icon={visible ? <EyeOff /> : <Eye />}
              disabled={disabled}
              aria-disabled={busy || undefined}
              onClick={() => !busy && setVisible(!visible)}
            />
          </Tooltip>
        </span>
      }
      {...props}
    />
  );
}

type CodeFieldProps = Omit<TextFieldProps, 'type' | 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  offersBackupCode?: boolean;
};

export function CodeField({
  label,
  value,
  onValueChange,
  offersBackupCode = false,
  busy = false,
  disabled,
  ref,
  ...props
}: CodeFieldProps) {
  const [backup, setBackup] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!, []);
  const switchKind = () => {
    if (busy) return;
    flushSync(() => {
      onValueChange('');
      setBackup(!backup);
    });
    input.current!.focus();
  };
  const accept = backup ? backupCode : authenticatorCode;
  return (
    <InputField
      ref={input}
      type='text'
      label={backup ? 'Backup code' : label}
      look={cn('text-center', backup ? 'text-backup-code' : 'pl-code-gap text-code tabular-nums')}
      inputMode={backup ? 'text' : 'numeric'}
      autoComplete={backup ? 'off' : 'one-time-code'}
      autoCapitalize='none'
      autoCorrect='off'
      spellCheck={false}
      placeholder={backup ? 'xxxxx-xxxxx' : '000000'}
      value={value}
      onChange={(event) => onValueChange(accept(event.target.value))}
      busy={busy}
      disabled={disabled}
      after={
        offersBackupCode && (
          <span className='flex wide:pointer-coarse:pt-1.25'>
            <Button
              variant='text'
              disabled={disabled}
              aria-disabled={busy || undefined}
              onClick={switchKind}
            >
              {backup ? 'Use your authenticator app' : 'Use a backup code'}
            </Button>
          </span>
        )
      }
      {...props}
    />
  );
}

type CopyFieldProps = Pick<FieldWords, 'label' | 'hint'> & {value: string; copyLabel?: string};

export function CopyField(props: CopyFieldProps) {
  const {copy, copied, failed} = useCopy(props.value);
  return <CopyFieldLook {...props} copied={copied} refused={failed} onCopy={() => void copy()} />;
}

export function CopyFieldLook({
  value,
  copyLabel = 'Copy',
  copied,
  refused,
  onCopy,
  ...words
}: CopyFieldProps & CopyState) {
  return (
    <InputField
      readOnly
      value={value}
      spellCheck={false}
      autoComplete='off'
      look='font-mono text-ellipsis'
      onFocus={(event) => event.currentTarget.select()}
      failure={copyFailure(refused)}
      end={<CopyButton label={copyLabel} copied={copied} onCopy={onCopy} />}
      {...words}
    />
  );
}

type AmountFieldProps = Omit<TextFieldProps, 'type' | 'inputMode'> & {
  currency: string;
  action?: ReactNode;
};

export function AmountField({currency, ...props}: AmountFieldProps) {
  const currencyId = useId();
  return (
    <InputField
      type='text'
      inputMode='decimal'
      autoComplete='off'
      placeholder='0.00'
      look='tabular-nums'
      endId={currencyId}
      end={
        <span id={currencyId} className='pointer-events-none shrink-0 text-detail'>
          {currency}
        </span>
      }
      {...props}
    />
  );
}

export function RowField(props: InputProps) {
  return (
    <span
      data-field
      className={cn(
        FIELD_BOX,
        'min-h-touch w-auto min-w-0 flex-[1_1_7rem] wide:pointer-fine:min-h-9',
      )}
      onMouseDown={focusInput}
    >
      <input className={cn(FIELD_INPUT, 'h-touch text-right wide:pointer-fine:h-9')} {...props} />
    </span>
  );
}

type SearchFieldProps = Omit<InputProps, 'value' | 'defaultValue'> & {
  label: string;
  size?: 'large';
  text: string;
  input?: ReactElement<ComponentProps<'input'>>;
  onClear: () => void;
  fromRow?: boolean;
  shortHint?: string;
};

export function SearchField({
  label,
  size,
  shortHint,
  text,
  input = <input value={text} />,
  onClear,
  fromRow = false,
  ...props
}: SearchFieldProps) {
  const hasText = text !== '';
  const wholeHint = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useMeasured(
    wholeHint,
    shortHint === undefined ? null : `${label}${hasText}`,
    (hint) => [hint.closest('label')!.querySelector('input')!],
    (hint, [room]) => setFits(widthOf(hint) <= widthOf(room)),
  );
  const field = cloneElement(input, {
    type: 'search',
    'aria-label': label,
    placeholder: fits ? label : shortHint,
    className: FIELD_INPUT,
    ...props,
  });
  const clear = ({currentTarget}: MouseEvent<HTMLButtonElement>) => {
    onClear();
    currentTarget.closest('label')!.querySelector('input')!.focus();
  };
  const clearFirst = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !(event.target instanceof HTMLInputElement)) return;
    const composes = isComposing(event.nativeEvent);
    if (!composes && !hasText) return;
    event.stopPropagation();
    if (composes) return;
    event.preventDefault();
    onClear();
  };
  return (
    <label
      data-field
      className={cn(FIELD_BOX, size === 'large' && FIELD_LARGE, fromRow && 'from-row')}
      onKeyDownCapture={clearFirst}
    >
      <Search aria-hidden />
      {field}
      {shortHint !== undefined && (
        <span aria-hidden className='invisible absolute size-0 overflow-clip'>
          <span
            ref={wholeHint}
            data-label={label}
            className='block w-max text-field after:content-[attr(data-label)]'
          />
        </span>
      )}
      {hasText && (
        <span className='-mr-2 flex shrink-0'>
          <IconButton variant='field' label='Clear search' icon={<X />} onClick={clear} />
        </span>
      )}
    </label>
  );
}
