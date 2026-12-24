import {Combobox} from '@base-ui/react/combobox';
import {Check} from 'lucide-react';
import {type ReactNode, useRef} from 'react';

import {cn} from '@/utils/cn';
import {selectionHaptic} from '@/utils/haptics';

import {CHOICE, ChoiceLabel, Tick} from './choice';
import {SearchField} from './field';

export type SearchItem = {value: string; label: string; keywords?: string; mark?: ReactNode};

type Shared = {
  label: string;
  defaultQuery?: string;
  items: SearchItem[];
  empty: string;
  instead?: ReactNode;
  onQueryChange?: (query: string) => void;
};

type SearchListProps = Shared &
  (
    | {multiple: true; value: string[]; onValueChange: (value: string[]) => void}
    | {multiple?: false; value: string | null; onValueChange: (value: string) => void}
  );

export function SearchList(props: SearchListProps) {
  const {label, items, empty, instead, defaultQuery, onQueryChange, multiple = false} = props;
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
    selectionHaptic(pointerType.current);
    if (props.multiple)
      props.onValueChange([...unlisted, ...(next as SearchItem[]).map((item) => item.value)]);
    else if (next) props.onValueChange((next as SearchItem).value);
  };
  return (
    <Combobox.Root
      inline
      defaultInputValue={defaultQuery}
      onInputValueChange={onQueryChange}
      filter={onQueryChange ? null : undefined}
      open
      items={items}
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
        <div className='pinned top-0 z-10 bg-paper pb-1.5'>
          <SearchField label={label} input={<Combobox.Input />} />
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
          {(item: SearchItem) => {
            const checked = chosen.has(item.value);
            return (
              <Combobox.Item
                key={item.value}
                value={item}
                render={<button type='button' />}
                nativeButton
                className={cn(CHOICE, 'scroll-mt-search-room whole:scroll-mt-0')}
              >
                <ChoiceLabel mark={item.mark} checked={checked}>
                  {item.label}
                </ChoiceLabel>
                {multiple ? (
                  <Tick checked={checked} />
                ) : (
                  checked && (
                    <Check
                      aria-hidden
                      className='ml-auto size-check shrink-0 icon-stroke text-action'
                    />
                  )
                )}
              </Combobox.Item>
            );
          }}
        </Combobox.List>
      </div>
    </Combobox.Root>
  );
}
