import {Field} from '@base-ui/react/field';
import {Check, Copy, Eye, EyeOff, Search, X} from 'lucide-react';
import {
  type ComponentProps,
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
import {authenticatorCode, backupCode} from '@/utils/login-code';

import {Button} from './button';
import {GivesWay} from './gives-way';
import {IconButton} from './icon-button';
import {Tooltip} from './tooltip';
import {WidestLabel} from './widest-label';

export const FIELD_LOOK =
  'rounded-field bg-surface px-3 forced-colors:border forced-colors:border-forced-edge';
const FIELD_BOX = cn(
  FIELD_LOOK,
  'focus-inside field-ring flex min-h-field w-full items-center gap-2.5 font-text text-ink-quiet has-disabled:opacity-50 [&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);
const FIELD_INPUT =
  'h-field min-w-0 flex-1 bg-transparent text-field text-ink outline-none placeholder:text-ink-quiet [&::-webkit-search-cancel-button]:appearance-auto';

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
  error?: string;
  errorRoom?: readonly string[];
};

type FieldFrameProps = FieldWords & {
  name: (label: ReactNode) => ReactNode;
  lineId: string;
  after?: ReactNode;
  children: ReactNode;
};

const NO_ROOM: readonly string[] = [];

export function FieldFrame({
  label,
  labelAction,
  hint,
  error,
  errorRoom = NO_ROOM,
  name,
  lineId,
  after,
  children,
}: FieldFrameProps) {
  const failure = {text: error, room: errorRoom};
  const givesWay = hint === undefined;
  const shownLabel = givesWay ? (
    <GivesWay failure={failure} id={lineId} className='items-end'>
      {name(label)}
    </GivesWay>
  ) : (
    name(label)
  );
  return (
    <div className='flex flex-col font-text'>
      <div
        className={cn(
          'flex text-field-label text-ink-quiet',
          labelAction &&
            'items-baseline-last justify-between gap-x-3 *:last:min-h-link *:last:shrink-0 *:last:items-end *:last:pb-1.5 wide:pointer-coarse:pb-1.25',
        )}
      >
        <span className='min-w-0 flex-1 pb-1.5'>{shownLabel}</span>
        {labelAction}
      </div>
      {children}
      {!givesWay && (
        <span className='pt-1.5 text-detail text-ink-quiet'>
          <GivesWay failure={failure} id={error === undefined ? undefined : lineId}>
            <span
              id={error === undefined ? lineId : undefined}
              aria-hidden={error !== undefined || undefined}
            >
              {hint}
            </span>
          </GivesWay>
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
  };

function InputField({
  label,
  labelAction,
  hint,
  error,
  errorRoom,
  busy = false,
  refused,
  look,
  end,
  endId,
  after,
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
  const hasLine = hint !== undefined || error !== undefined;
  return (
    <FieldFrame
      {...{label, labelAction, hint, error, errorRoom, lineId, after}}
      name={(text) => (
        <label id={labelId} htmlFor={id}>
          {text}
        </label>
      )}
    >
      <span data-field className={FIELD_BOX} onMouseDown={focusInput}>
        <input
          id={id}
          ref={input}
          readOnly={busy || readOnly}
          aria-invalid={error !== undefined || undefined}
          aria-labelledby={endId && `${labelId} ${endId}`}
          aria-describedby={hasLine ? lineId : undefined}
          className={cn(FIELD_INPUT, look)}
          {...props}
        />
        {end}
      </span>
    </FieldFrame>
  );
}

type TextFieldProps = FieldInput & FieldWords;

export function TextField(props: TextFieldProps) {
  if (props.hint !== undefined || props.errorRoom !== undefined || props.labelAction !== undefined)
    return <InputField {...props} />;
  return <GrowingField {...props} />;
}

function GrowingField({label, error, busy, refused, ref, readOnly, ...props}: TextFieldProps) {
  const input = useRefusedInput(ref, {refused, busy});
  return (
    <Field.Root invalid={!!error} className='flex flex-col gap-1.5 font-text'>
      <Field.Label className='text-field-label text-ink-quiet'>{label}</Field.Label>
      <span data-field className={FIELD_BOX} onMouseDown={focusInput}>
        <Field.Control ref={input} className={FIELD_INPUT} readOnly={busy || readOnly} {...props} />
      </span>
      <div role='status' className='empty:absolute'>
        {error && (
          <Field.Error match className='text-detail text-negative'>
            {error}
          </Field.Error>
        )}
      </div>
    </Field.Root>
  );
}

export function DateField(props: Omit<TextFieldProps, 'type'>) {
  return <TextField type='date' {...props} />;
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

const COPY_REFUSED = "Couldn't copy. Select it and copy it by hand.";
const COPY_REFUSED_ROOM = [COPY_REFUSED];

type CopyFieldProps = Pick<FieldWords, 'label' | 'hint'> & {value: string; copyLabel?: string};

export function CopyField({value, copyLabel = 'Copy', ...words}: CopyFieldProps) {
  const {copy, copied, failed} = useCopy(value);
  return (
    <>
      <InputField
        readOnly
        value={value}
        spellCheck={false}
        autoComplete='off'
        look='font-mono text-ellipsis'
        onFocus={(event) => event.currentTarget.select()}
        error={failed ? COPY_REFUSED : undefined}
        errorRoom={COPY_REFUSED_ROOM}
        end={
          <span className='-mr-1.5 flex shrink-0'>
            <Button
              variant='text'
              bleeds='start'
              icon={copied ? <Check /> : <Copy />}
              onClick={() => void copy()}
            >
              <WidestLabel labels={[copyLabel, 'Copied']}>
                {copied ? 'Copied' : copyLabel}
              </WidestLabel>
            </Button>
          </span>
        }
        {...words}
      />
      <span role='status' className='sr-only'>
        {copied && 'Copied'}
      </span>
    </>
  );
}

type AmountFieldProps = Omit<TextFieldProps, 'type' | 'inputMode'> & {currency: string};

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

type SearchFieldProps = InputProps & {
  label: string;
  input?: ReactElement<ComponentProps<'input'>>;
  onClear?: () => void;
};

export function SearchField({label, input = <input />, onClear, ...props}: SearchFieldProps) {
  return (
    <label data-field className={FIELD_BOX}>
      <Search aria-hidden />
      {cloneElement(input, {
        type: 'search',
        'aria-label': label,
        placeholder: label,
        className: cn(FIELD_INPUT, onClear && '[&::-webkit-search-cancel-button]:appearance-none'),
        ...props,
      })}
      {onClear && (
        <span className='-mr-2 flex shrink-0'>
          <IconButton variant='field' label='Clear search' icon={<X />} onClick={onClear} />
        </span>
      )}
    </label>
  );
}
