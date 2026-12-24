import {ChevronDown} from 'lucide-react';
import {Fragment, type MouseEvent, type ReactNode, useEffect, useId, useRef, useState} from 'react';

import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {ChoiceBones} from './choice';
import {FailedLoad} from './failed-load';
import {FIELD_LOOK, FieldFrame, type FieldWords} from './field';
import {GivesWay} from './gives-way';
import {Layer} from './layer';
import {Menu, MenuDivider, MenuRadioGroup, MenuRadioItem, MenuStartsAtChosen} from './menu';
import {type SearchItem, SearchList} from './search-list';

type ShortOption = {value: string; label: string; startsGroup?: boolean};

type LongList = {
  label: string;
  noMatch: string;
  empty?: string;
  state?: {loading: string} | {failed: string; failure: Failure};
};

type SelectFieldProps = Omit<FieldWords, 'labelAction'> & {
  value: string | null;
  onValueChange: (value: string) => void;
  shown?: string;
  placeholder?: string;
  saving?: boolean;
  disabled?: boolean;
  look?: 'field' | 'text';
  'data-sample'?: string;
} & (
    | {options: readonly ShortOption[]; search?: undefined}
    | {options: SearchItem[]; search: LongList}
  );

const LOOKS = {
  field: cn(FIELD_LOOK, 'group/select flex min-h-field w-full gap-2.5 text-field'),
  text: 'flex min-h-link max-w-full gap-link-gap rounded-focus px-bleed text-link text-action enabled:not-aria-disabled:hover:underline',
} as const;

export function SelectField(props: SelectFieldProps) {
  const {label, hint, error, errorRoom, value, onValueChange, options, search} = props;
  const {shown, placeholder = 'Choose', saving = false, disabled, look = 'field'} = props;
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const lineId = `${id}-line`;
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const pointerType = useRef('');
  const current = shown ?? options.find((option) => option.value === value)?.label;
  const changeOpen = (next: boolean) => {
    if (!next || !saving) setOpen(next);
  };
  const choose = (next: string) => {
    setOpen(false);
    if (next === value) return;
    onValueChange(next);
  };

  const trigger = (
    <button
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
      aria-disabled={saving || undefined}
      aria-labelledby={`${labelId} ${valueId}`}
      aria-describedby={hint !== undefined || error !== undefined ? lineId : undefined}
      data-variant={look === 'field' ? 'field' : undefined}
      className={cn(
        'hit-area press cursor-pointer items-center text-left font-text text-ink focus-inside disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default',
        'transition-[color,scale,opacity] duration-press [&_svg]:size-field-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
        LOOKS[look],
      )}
    >
      <span
        id={valueId}
        className={cn(
          'min-w-0 truncate',
          look === 'field' && 'flex-1',
          (saving || current === undefined) && 'text-ink-quiet',
        )}
      >
        {saving ? 'Saving…' : (current ?? placeholder)}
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
      <Layer open={open} title={label} opener={opener} onClose={() => setOpen(false)}>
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
  const name = (text: ReactNode) => <span id={labelId}>{text}</span>;
  return (
    <div data-sample={props['data-sample']} className='font-text'>
      {look === 'field' ? (
        <FieldFrame {...{label, hint, error, errorRoom, name, lineId}}>{picker}</FieldFrame>
      ) : (
        <div className='flex min-h-property items-center justify-between gap-x-3'>
          <span className='min-w-0 flex-1 text-property text-ink-quiet'>
            <GivesWay failure={{text: error, room: errorRoom ?? []}} id={lineId}>
              {name(label)}
            </GivesWay>
          </span>
          <span className='-mr-bleed flex max-w-3/5 min-w-0 shrink-0'>{picker}</span>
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
  search: {label, noMatch, empty = noMatch, state},
  value,
  onChoose,
}: {
  options: SearchItem[];
  search: LongList;
  value: string | null;
  onChoose: (value: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = list.current!.querySelector('[role="option"][aria-selected="true"]');
    chosen?.scrollIntoView({block: 'center'});
  }, []);
  const instead = () => {
    if (state && 'loading' in state) return <ChoiceBones label={state.loading} count={5} />;
    if (state) return <FailedLoad size='line' title={state.failed} failure={state.failure} />;
    return undefined;
  };
  return (
    <div ref={list} className='min-h-picker-list'>
      <SearchList
        clearable
        label={label}
        empty={options.length === 0 ? empty : noMatch}
        instead={instead()}
        items={state ? [] : options}
        value={value}
        onValueChange={onChoose}
      />
    </div>
  );
}
