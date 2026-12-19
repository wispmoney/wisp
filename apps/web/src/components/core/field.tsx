import {Field} from '@base-ui/react/field';
import {Search} from 'lucide-react';
import {
  type ComponentProps,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  cloneElement,
} from 'react';

const FIELD_BOX =
  'field-ring flex min-h-field w-full items-center has-disabled:opacity-50 gap-2.5 rounded-field bg-surface px-3 font-text text-ink-quiet [&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke';
const FIELD_INPUT =
  'h-field min-w-0 flex-1 bg-transparent text-field text-ink outline-none placeholder:text-ink-quiet [&::-webkit-search-cancel-button]:appearance-auto';

const focusInput = (event: MouseEvent<HTMLElement>) => {
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  event.currentTarget.querySelector('input')?.focus();
};

type InputProps = Omit<ComponentProps<'input'>, 'className' | 'size'>;

type TextFieldProps = InputProps & {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
};

/** A field on a phone is at least 16 px, because iOS zooms into smaller ones. */
export function TextField({label, hint, error, ...props}: TextFieldProps) {
  return (
    <Field.Root invalid={!!error} className='flex flex-col gap-1.5 font-text'>
      <Field.Label className='text-field-label text-ink-quiet'>{label}</Field.Label>
      <span data-field className={FIELD_BOX} onMouseDown={focusInput}>
        <Field.Control className={FIELD_INPUT} {...props} />
      </span>
      {hint && !error && (
        <Field.Description className='text-detail text-ink-quiet'>{hint}</Field.Description>
      )}
      {error && (
        <Field.Error match className='text-detail text-negative'>
          {error}
        </Field.Error>
      )}
    </Field.Root>
  );
}

export function DateField(props: Omit<TextFieldProps, 'type'>) {
  return <TextField type='date' {...props} />;
}

type SearchFieldProps = InputProps & {
  label: string;
  input?: ReactElement<ComponentProps<'input'>>;
};

export function SearchField({label, input = <input />, ...props}: SearchFieldProps) {
  return (
    <label data-field className={FIELD_BOX}>
      <Search aria-hidden />
      {cloneElement(input, {
        type: 'search',
        'aria-label': label,
        placeholder: label,
        className: FIELD_INPUT,
        ...props,
      })}
    </label>
  );
}
