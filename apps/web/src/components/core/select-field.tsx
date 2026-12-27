import {ChevronDown} from 'lucide-react';
import {Fragment, type MouseEvent, type ReactNode, type Ref, useId, useRef, useState} from 'react';

import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {ChoiceBones} from './choice';
import {FailedLoad} from './failed-load';
import {FIELD_LOOK, FieldFrame, type FieldWords} from './field';
import {type FailureInPlace, GivesWay} from './gives-way';
import {Layer} from './layer';
import {Menu, MenuDivider, MenuRadioGroup, MenuRadioItem, MenuStartsAtChosen} from './menu';
import {type SearchItem, SearchList} from './search-list';
import {PRESSABLE, TEXT_ROOM, TEXT_VARIANT} from './text-look';
import {WidestLabel} from './widest-label';

type ShortOption = {value: string; label: string; startsGroup?: boolean};

type LongList = {
  label: string;
  noMatch: string | ((query: string) => string);
  empty?: string;
  state?: {loading: string} | {failed: string; failure: Failure};
};

type SelectFieldProps = Omit<FieldWords, 'labelAction' | 'failure'> & {
  failure?: FailureInPlace;
  value: string | null;
  onValueChange: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  shown?: string;
  placeholder?: string;
  saving?: boolean;
  busy?: boolean;
  disabled?: boolean;
  look?: 'field' | 'text';
  action?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
} & (
    | {options: readonly ShortOption[]; search?: undefined}
    | {options: SearchItem[]; search: LongList}
  );

const LOOKS = {
  field: cn(
    FIELD_LOOK,
    'hit-area press focus-inside group/select flex min-h-field w-full gap-2.5 text-left text-field text-ink disabled:opacity-50',
    '[&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
  ),
  text: cn(PRESSABLE, TEXT_VARIANT, TEXT_ROOM, 'mx-0 flex max-w-full min-w-0'),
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
  const pointerType = useRef('');
  const chosen = options.find((option) => option.value === value);
  const current = shown ?? chosen?.label;
  const mark =
    look === 'text' && shown === undefined && chosen && 'mark' in chosen ? chosen.mark : undefined;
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
  const said = saving ? 'Saving…' : words;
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
        busy && look === 'field' && 'opacity-50',
      )}
    >
      {mark}
      <span
        id={valueId}
        className={cn(
          'min-w-0 truncate',
          look === 'field' && 'flex-1',
          (saving || current === undefined) && 'text-ink-quiet',
        )}
      >
        {shownValue}
      </span>
      <ChevronDown
        aria-hidden
        className={
          look === 'field'
            ? 'text-ink-quiet group-hover/select:group-not-aria-disabled/select:group-enabled/select:text-action'
            : undefined
        }
      />
    </button>
  );

  const picker = search ? (
    <>
      {trigger}
      <Layer open={open} title={label} opener={opener} onClose={() => changeOpen(false)}>
        <LongOptions options={options} search={search} value={value} onChoose={choose} />
      </Layer>
    </>
  ) : (
    <Menu title={label} open={open} onOpenChange={changeOpen} trigger={trigger}>
      <MenuStartsAtChosen>
        <div
          onPointerDownCapture={(event) => {
            pointerType.current = event.pointerType;
          }}
          onKeyDownCapture={() => {
            pointerType.current = '';
          }}
        >
          <MenuRadioGroup
            value={value ?? ''}
            onValueChange={(next) => {
              if (next !== value) selectionHaptic(pointerType.current);
              choose(next);
            }}
          >
            {options.map((option) => (
              <Fragment key={option.value}>
                {option.startsGroup && <MenuDivider />}
                <MenuRadioItem value={option.value}>{option.label}</MenuRadioItem>
              </Fragment>
            ))}
          </MenuRadioGroup>
        </div>
      </MenuStartsAtChosen>
    </Menu>
  );
  const name = (text: ReactNode) => (
    <label id={labelId} htmlFor={id}>
      {text}
    </label>
  );
  return (
    <div data-select className='font-text'>
      {look === 'field' ? (
        <FieldFrame {...{label, hint, failure, name, lineId}}>
          {action ? (
            <div className='flex flex-col gap-2.5 wide:flex-row wide:items-start'>
              <div className='min-w-0 flex-1'>{picker}</div>
              {action}
            </div>
          ) : (
            picker
          )}
        </FieldFrame>
      ) : (
        <div className='flex min-h-property items-center justify-between'>
          <span
            className={cn(
              '-mr-1 flex-1 text-property text-ink-quiet',
              failed ? 'min-w-0' : 'min-w-min',
            )}
          >
            {failure ? (
              <GivesWay failure={failure} id={lineId}>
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
  search: {label, noMatch, empty, state},
  value,
  onChoose,
}: {
  options: SearchItem[];
  search: LongList;
  value: string | null;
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
        clearable
        label={label}
        empty={(options.length === 0 && empty) || noMatch}
        instead={instead()}
        items={state ? [] : options}
        value={value}
        onValueChange={onChoose}
      />
    </div>
  );
}
