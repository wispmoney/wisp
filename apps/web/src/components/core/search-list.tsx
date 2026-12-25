import {Combobox} from '@base-ui/react/combobox';
import {ChevronRight} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {CHOICE, ChoiceLabel, ChosenCheck, Tick} from './choice';
import {SearchField} from './field';

export type SearchItem = {
  value: string;
  label: string;
  keywords?: string;
  mark?: ReactNode;
  note?: string;
  group?: string;
};
type ItemGroup = {value: string; items: SearchItem[]};

function groupsOf(items: SearchItem[]): ItemGroup[] | undefined {
  if (!items.some((item) => item.group)) return undefined;
  const groups = new Map<string, SearchItem[]>();
  for (const item of items) {
    const name = item.group ?? '';
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].map(([value, items]) => ({value, items}));
}

type Shared = {
  label: string;
  defaultQuery?: string;
  items: SearchItem[];
  empty: string;
  instead?: ReactNode;
  onQueryChange?: (query: string) => void;
  clearable?: boolean;
  leadsOn?: boolean;
};

type SearchListProps = Shared &
  (
    | {multiple: true; value: string[]; onValueChange: (value: string[]) => void}
    | {multiple?: false; value: string | null; onValueChange: (value: string) => void}
  );

export function SearchList(props: SearchListProps) {
  const {label, items, empty, instead, defaultQuery, onQueryChange, multiple = false} = props;
  const {clearable = false, leadsOn = false} = props;
  const [query, setQuery] = useState(defaultQuery ?? '');
  const groups = groupsOf(items);
  const single = props.multiple || props.value === null ? [] : [props.value];
  const chosen = new Set(props.multiple ? props.value : single);
  const selected = items.filter((item) => chosen.has(item.value));
  const unlisted = [...chosen].filter((value) => !items.some((item) => item.value === value));
  const pointerType = useRef('');
  const list = useRef<HTMLDivElement>(null);
  const showHighlighted = (_: unknown, {reason, index}: Combobox.Root.HighlightEventDetails) => {
    if (reason !== 'keyboard') return;
    const option = list.current!.querySelectorAll('[role="option"]')[index];
    (option ?? list.current!.querySelector('input')).scrollIntoView({block: 'nearest'});
  };
  const change = (next: SearchItem | SearchItem[] | null) => {
    const isNew = props.multiple || (next as SearchItem | null)?.value !== props.value;
    if (isNew) selectionHaptic(pointerType.current);
    if (props.multiple)
      props.onValueChange([...unlisted, ...(next as SearchItem[]).map((item) => item.value)]);
    else if (next) props.onValueChange((next as SearchItem).value);
  };
  const clear = () => {
    setQuery('');
    onQueryChange?.('');
    list.current!.querySelector('input')!.focus();
  };
  const clearFirst = (event: KeyboardEvent) => {
    if (!clearable || event.key !== 'Escape' || !query) return;
    event.preventDefault();
    event.stopPropagation();
    clear();
  };
  const end = (item: SearchItem, checked: boolean) => {
    if (multiple) return <Tick checked={checked} />;
    return (checked || item.note !== undefined) && <ChosenCheck shown={checked} />;
  };
  const option = (item: SearchItem) => {
    const checked = chosen.has(item.value);
    return (
      <Combobox.Item
        key={item.value}
        value={item}
        render={<button type='button' />}
        nativeButton
        className={cn(CHOICE, 'scroll-mt-search-room whole:scroll-mt-0')}
      >
        <ChoiceLabel mark={item.mark} checked={checked} cut={leadsOn || item.note !== undefined}>
          {item.label}
        </ChoiceLabel>
        {item.note !== undefined && (
          <span className='shrink-0 text-detail text-ink-quiet tabular-nums'>{item.note}</span>
        )}
        {leadsOn && (
          <ChevronRight aria-hidden className='size-4 shrink-0 icon-stroke text-ink-quiet' />
        )}
        {!leadsOn && end(item, checked)}
      </Combobox.Item>
    );
  };
  return (
    <Combobox.Root
      inline
      inputValue={query}
      onInputValueChange={(next) => {
        setQuery(next);
        onQueryChange?.(next);
      }}
      filter={onQueryChange ? null : undefined}
      open
      items={groups ?? items}
      multiple={multiple}
      value={multiple ? selected : (selected[0] ?? null)}
      onValueChange={change}
      itemToStringLabel={({label, keywords}: SearchItem) =>
        keywords ? `${label} ${keywords}` : label
      }
      isItemEqualToValue={(item: SearchItem, value: SearchItem) => item.value === value.value}
      highlightItemOnHover={false}
      onItemHighlighted={showHighlighted}
    >
      <div
        ref={list}
        data-search-list
        onPointerDownCapture={(event) => {
          pointerType.current = event.pointerType;
        }}
        onKeyDownCapture={() => {
          pointerType.current = '';
        }}
      >
        <div className='pinned-paper top-0 z-10 pb-1.5 [--pinned-past:calc(var(--spacing-past-pinned)+var(--spacing-hairline))] [--pinned-rise:calc(var(--spacing-hairline)*-1)]'>
          <SearchField
            label={label}
            input={<Combobox.Input onKeyDownCapture={clearFirst} />}
            onClear={clearable && query ? clear : undefined}
          />
        </div>
        {instead || (
          <Combobox.Empty
            data-no-matches
            className='py-4 font-text text-copy text-ink-quiet empty:hidden'
          >
            {empty}
          </Combobox.Empty>
        )}
        <Combobox.List aria-label={label} className='outline-none'>
          {groups
            ? ({value: name, items}: ItemGroup) => (
                <Combobox.Group key={name} items={items}>
                  <Combobox.GroupLabel className='pt-3 pb-1 font-text text-group text-ink-quiet'>
                    {name}
                  </Combobox.GroupLabel>
                  <Combobox.Collection>{option}</Combobox.Collection>
                </Combobox.Group>
              )
            : option}
        </Combobox.List>
      </div>
    </Combobox.Root>
  );
}
