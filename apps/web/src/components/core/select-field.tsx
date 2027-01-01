import {ChevronDown} from 'lucide-react';
import {type MouseEvent, type ReactNode, type Ref, useId, useState} from 'react';

import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';

import {ChoiceBones} from './choice';
import {FailedLoad} from './failed-load';
import {FieldFrame, type FieldWords} from './field';
import {type FailureInPlace, GivesWay} from './gives-way';
import {IconInLine} from './icon-in-line';
import {Layer} from './layer';
import {type SearchItem, SearchList} from './search-list';
import {OptionsMenu, type ShortOption} from './select';
import {SELECT_BAR, SELECT_FIELD} from './select-look';
import {PRESSABLE, TEXT_ROOM, TEXT_VARIANT} from './text-look';
import {WidestLabel} from './widest-label';

type LongList = {
  label: string;
  what: string;
  help?: string;
  empty?: string;
  state?: {loading: string} | {failed: string; failure: Failure};
};

type SelectFieldProps = Omit<FieldWords, 'labelAction' | 'failure'> & {
  value: string | null;
  onValueChange: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  shown?: string;
  placeholder?: string;
  saving?: boolean;
  busy?: boolean;
  disabled?: boolean;
  action?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
} & (
    | {look?: 'field'; failure?: FieldWords['failure']}
    | {look: 'text'; failure?: FailureInPlace}
    | {look: 'bar'; failure?: undefined}
  ) &
  (
    | {options: readonly ShortOption[]; search?: undefined}
    | {options: SearchItem[]; search: LongList}
  );

const LOOKS = {
  field: SELECT_FIELD,
  bar: SELECT_BAR,
  text: cn(PRESSABLE, TEXT_VARIANT, TEXT_ROOM, 'mx-0 flex max-w-full min-w-0 pl-bleed-to-label'),
} as const;

export function SelectField(props: SelectFieldProps) {
  const {label, hint, failure, value, onValueChange, onOpenChange, options, search} = props;
  const {shown, placeholder = 'Choose', saving = false, busy = false, look = 'field'} = props;
  const {action, disabled, ref} = props;
  const locked = saving || busy;
  const failed = failure?.text !== undefined;
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const lineId = `${id}-line`;
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [field, setField] = useState<HTMLElement | null>(null);
  const chosen = options.find((option) => option.value === value);
  const drawn = chosen && 'drawn' in chosen ? chosen.drawn : undefined;
  const current = shown ?? chosen?.label;
  const mark =
    look !== 'field' && shown === undefined && chosen && 'mark' in chosen ? chosen.mark : undefined;
  const changeOpen = (next: boolean) => {
    if (next && locked) return;
    setOpen(next);
    onOpenChange?.(next);
  };
  const choose = (next: string) => {
    changeOpen(false);
    if (next === value) return;
    onValueChange(next);
  };

  const words = current ?? placeholder;
  const said = saving ? 'Saving…' : (shown === undefined && drawn) || words;
  const shownValue =
    look === 'text' && props.saving !== undefined ? (
      <WidestLabel labels={[words, 'Saving…']} className='grid-cols-1 text-right *:truncate'>
        {said}
      </WidestLabel>
    ) : (
      said
    );

  const trigger = (
    <button
      ref={ref}
      id={id}
      type='button'
      {...(search && {
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        onClick: (event: MouseEvent<HTMLElement>) => {
          setOpener(event.currentTarget);
          changeOpen(true);
        },
      })}
      disabled={disabled}
      aria-disabled={locked || undefined}
      aria-labelledby={`${labelId} ${valueId}`}
      aria-describedby={hint !== undefined || failed ? lineId : undefined}
      aria-invalid={failed || undefined}
      data-variant={look}
      className={cn(
        'items-center font-text',
        'transition-[color,scale,opacity] duration-press',
        LOOKS[look],
        busy && look !== 'text' && 'opacity-50',
      )}
    >
      {mark}
      <IconInLine>{chosen && 'icon' in chosen && chosen.icon}</IconInLine>
      <span
        id={valueId}
        className={cn(
          'min-w-0 truncate',
          look !== 'text' && 'flex-1',
          (saving || current === undefined) && 'text-ink-quiet',
        )}
      >
        {shownValue}
      </span>
      <IconInLine>
        <ChevronDown
          aria-hidden
          className={
            look !== 'text'
              ? 'text-ink-quiet group-hover/select:group-not-aria-disabled/select:group-enabled/select:text-action'
              : undefined
          }
        />
      </IconInLine>
    </button>
  );

  const picker = search ? (
    <>
      {trigger}
      <Layer
        open={open}
        title={label}
        opener={opener}
        field={look === 'bar' ? undefined : field}
        startsInSearch={look === 'bar'}
        onClose={() => changeOpen(false)}
      >
        <LongOptions
          options={options}
          search={search}
          value={value}
          isBar={look === 'bar'}
          onChoose={choose}
        />
      </Layer>
    </>
  ) : (
    <OptionsMenu
      title={label}
      open={open}
      onOpenChange={changeOpen}
      trigger={trigger}
      field={field}
      value={value}
      onValueChange={onValueChange}
      options={options}
    />
  );
  const name = (text: ReactNode) => (
    <label id={labelId} htmlFor={id} className={look === 'bar' ? 'sr-only' : undefined}>
      {text}
    </label>
  );
  return (
    <div data-select className='font-text'>
      {props.look === 'bar' && (
        <div ref={setField}>
          {name(label)}
          {picker}
        </div>
      )}
      {(props.look === undefined || props.look === 'field') && (
        <FieldFrame {...{label, hint, failure: props.failure, name, lineId}}>
          {action ? (
            <div className='flex flex-col gap-2.5 wide:flex-row wide:items-start'>
              <div ref={setField} className='min-w-0 flex-1'>
                {picker}
              </div>
              {action}
            </div>
          ) : (
            <div ref={setField}>{picker}</div>
          )}
        </FieldFrame>
      )}
      {props.look === 'text' && (
        <div className='flex min-h-property items-center justify-between'>
          <span
            className={cn('flex-1 text-property text-ink-quiet', failed ? 'min-w-0' : 'min-w-min')}
          >
            {props.failure ? (
              <GivesWay failure={props.failure} id={lineId}>
                {name(label)}
              </GivesWay>
            ) : (
              name(label)
            )}
          </span>
          <span className={cn('-mr-bleed flex min-w-0', failed && 'max-w-2/3 shrink-0')}>
            {picker}
          </span>
        </div>
      )}
      <span role='status' className='sr-only'>
        {saving && 'Saving…'}
      </span>
    </div>
  );
}

function LongOptions({
  options,
  search: {label, what, help, empty, state},
  value,
  isBar,
  onChoose,
}: {
  options: SearchItem[];
  search: LongList;
  value: string | null;
  isBar: boolean;
  onChoose: (value: string) => void;
}) {
  const instead = () => {
    if (state && 'loading' in state) return <ChoiceBones label={state.loading} count={5} />;
    if (state) return <FailedLoad size='line' title={state.failed} failure={state.failure} />;
    return undefined;
  };
  return (
    <div className='min-h-picker-list'>
      <SearchList
        label={label}
        {...{what, help, empty}}
        instead={instead()}
        items={state ? [] : options}
        value={value}
        fromWordStart={isBar}
        enterTakesOnlyMatch={isBar}
        onValueChange={onChoose}
      />
    </div>
  );
}
