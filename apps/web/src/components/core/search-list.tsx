import {Combobox} from '@base-ui/react/combobox';
import {ChevronDown, ChevronRight} from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {isComposing} from '@/utils/is-composing';
import {scrollerOf} from '@/utils/scroller-of';
import {matchesWordStart} from '@/utils/text-search';

import {CHOICE, ChoiceBones, ChoiceEnd, ChoiceLabel, ChosenCheck, Tick} from './choice';
import {EmptyText} from './empty-text';
import {FailedLoad} from './failed-load';
import {SearchField} from './field';
import type {FailureInPlace} from './gives-way';
import {ListRoom} from './list-room';
import {Mark} from './mark';
import {NoMatches} from './no-matches';
import {PINNED_SEARCH} from './pinned-search';

export type SearchItem = {
  value: string;
  label: string;
  keywords?: string;
  mark?: ReactNode;
  drawn?: ReactNode;
  group?: string;
  onlyFound?: boolean;
  note?: string;
};

type Folded = {
  label: string;
  icon: ReactNode;
  hint?: ReactNode;
  off?: boolean;
  open: boolean;
  onOpen: () => void;
};

type Saves = {
  item: string | null;
  saving: boolean;
  failure: FailureInPlace;
  locked?: (item: string) => 'saving' | 'off' | undefined;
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

type Answer = {
  pending: boolean;
  loading: string;
  failed: string;
  failure: Failure | undefined;
  searched?: string;
  marked?: boolean;
};

const BONES = 12;

type NoteOf = (clear: () => void) => ReactNode;

type Shared = {
  label: string;
  defaultQuery?: string;
  maxLength?: number;
  items: SearchItem[];
  what: string;
  help?: string;
  hasOwnStep?: boolean;
  empty?: string;
  instead?: ReactNode;
  answer?: Answer;
  onQueryChange?: (query: string) => void;
  folded?: Folded;
  leadsOn?: boolean;
  off?: boolean;
  fromWordStart?: boolean;
  enterTakesOnlyMatch?: boolean;
  line?: ReactNode;
  ownScroll?: {
    startsOverWith?: string;
    placeRef?: RefObject<number>;
    note?: NoteOf;
  };
};

type SearchListProps = Shared &
  (
    | {multiple: true; value: string[]; onValueChange: (value: string[]) => void}
    | {
        multiple?: false;
        value: string | null;
        onValueChange: (value: string) => void;
        saves?: Saves;
      }
  );

const OwnNote = ({note, clear}: {note: NoteOf; clear: () => void}) => note(clear);

export function SearchList(props: SearchListProps) {
  const {what, help, hasOwnStep = false} = props;
  const {label, empty, instead, defaultQuery, maxLength, onQueryChange, multiple = false} = props;
  const {
    folded,
    leadsOn = false,
    off = false,
    fromWordStart = false,
    enterTakesOnlyMatch = false,
    line,
    answer,
    ownScroll,
  } = props;
  const lineId = useId();
  const saves = props.multiple ? undefined : props.saves;
  const [query, setQuery] = useState(defaultQuery ?? '');
  const answered = (answer?.searched ?? query).trim();
  const [wasFolded] = useState(folded !== undefined && !folded.open);
  const items = query.trim() ? props.items : props.items.filter(({onlyFound}) => !onlyFound);
  const groups = groupsOf(items);
  const single = props.multiple || props.value === null ? [] : [props.value];
  const chosen = new Set(props.multiple ? props.value : single);
  const selected = items.filter((item) => chosen.has(item.value));
  const unlisted = [...chosen].filter((value) => !items.some((item) => item.value === value));
  const [marksRow, setMarksRow] = useState(false);
  const list = useKeptPlace(query, saves !== undefined && folded?.open !== false);
  const showHighlighted = (_: unknown, {reason, index}: Combobox.Root.HighlightEventDetails) => {
    if (reason !== 'keyboard') return;
    const option = list.current!.querySelectorAll('[role="option"]')[index];
    (option ?? list.current!.querySelector('input')!).scrollIntoView({block: 'nearest'});
  };
  const change = (next: SearchItem | SearchItem[] | null) => {
    if (saves || off) return;
    if (props.multiple)
      props.onValueChange([...unlisted, ...(next as SearchItem[]).map((item) => item.value)]);
    else if (next) props.onValueChange((next as SearchItem).value);
  };
  const ownFilter = fromWordStart ? startsWord : undefined;
  const filter = onQueryChange ? null : ownFilter;
  const clear = () => {
    setQuery('');
    onQueryChange?.('');
    list.current!.querySelector('input')!.focus();
  };
  const pick = (value: string) => {
    if (props.multiple || !saves || saves.locked?.(value)) return;
    props.onValueChange(value);
  };
  const option = (item: SearchItem) => {
    const checked = chosen.has(item.value);
    const locked = saves?.locked?.(item.value);
    const isSaved = saves?.item === item.value;
    return (
      <Combobox.Item
        key={item.value}
        value={item}
        render={<button type='button' />}
        nativeButton
        aria-disabled={off || undefined}
        {...(saves && {
          'aria-selected': checked,
          'aria-disabled': locked ? true : undefined,
          onClick: () => pick(item.value),
        })}
        className={cn(
          CHOICE,
          'scroll-mt-[calc(var(--spacing-search-room)+var(--line-room,0px)+var(--above-search,0px)+var(--past-fade,0px))] in-data-fills-page:scroll-mt-0 max-wide:[--past-fade:var(--spacing-past-fade)] whole:scroll-mt-0',
          (off || locked === 'off') && 'opacity-50',
        )}
      >
        <ChoiceLabel
          mark={item.mark}
          checked={checked}
          cut={leadsOn}
          note={item.note}
          failure={
            saves && {text: isSaved ? saves.failure.text : undefined, room: saves.failure.room}
          }
        >
          {item.drawn ?? item.label}
        </ChoiceLabel>
        {leadsOn && (
          <ChevronRight aria-hidden className='size-4 shrink-0 icon-stroke text-ink-quiet' />
        )}
        {saves && <ChoiceEnd checked={checked} saving={saves.saving && isSaved} />}
        {multiple && <Tick checked={checked} />}
        {!saves && !multiple && checked && <ChosenCheck />}
      </Combobox.Item>
    );
  };
  const inRoom = (options: ReactNode) =>
    ownScroll ? (
      <ListRoom
        label={label}
        startsOverWith={ownScroll.startsOverWith}
        placeRef={ownScroll.placeRef}
      >
        {ownScroll.note && <OwnNote note={ownScroll.note} clear={clear} />}
        {options}
      </ListRoom>
    ) : (
      options
    );
  if (folded && !folded.open)
    return (
      <div className={PINNED_SEARCH}>
        <button
          type='button'
          data-folded
          aria-expanded={false}
          aria-disabled={folded.off || undefined}
          onClick={folded.off ? undefined : folded.onOpen}
          className={cn(
            CHOICE,
            'min-h-search-room transition-opacity duration-press',
            folded.off && 'opacity-50',
          )}
        >
          <Mark size='choice' icon={folded.icon} />
          <span className='min-w-0 flex-1 wrap-anywhere'>{folded.label}</span>
          <span className='grid size-key shrink-0 place-items-center text-ink-soft'>
            {folded.hint}
            <ChevronDown
              aria-hidden
              className={cn(
                'size-field-glyph icon-stroke',
                folded.hint !== undefined && 'wide:pointer-fine:hidden',
              )}
            />
          </span>
        </button>
      </div>
    );
  return (
    <Combobox.Root
      inline
      inputValue={query}
      onInputValueChange={(next) => {
        setQuery(next);
        setMarksRow(true);
        onQueryChange?.(next);
      }}
      filter={filter}
      open
      items={groups ?? items}
      multiple={multiple}
      value={multiple ? selected : (!saves && selected[0]) || null}
      onValueChange={change}
      itemToStringLabel={searchedText}
      isItemEqualToValue={(item: SearchItem, value: SearchItem) => item.value === value.value}
      autoHighlight={saves !== undefined}
      highlightItemOnHover={false}
      onItemHighlighted={showHighlighted}
    >
      <div
        ref={list}
        data-search-list
        data-fills
        data-marks-row={marksRow || undefined}
        className='flow-root'
        onPointerDownCapture={() => setMarksRow(false)}
        onKeyDownCapture={({key}) => {
          if (key === 'ArrowDown' || key === 'ArrowUp') setMarksRow(true);
        }}
      >
        <div className={cn(PINNED_SEARCH, 'pb-search-gap')}>
          {line && (
            <div
              ref={keepsLineRoom}
              id={lineId}
              className='pb-2 font-text text-detail text-pretty text-ink-quiet'
            >
              {line}
            </div>
          )}
          <SearchField
            label={label}
            text={query}
            maxLength={maxLength}
            input={
              <Combobox.Input
                aria-describedby={line ? lineId : undefined}
                onKeyDown={({key, nativeEvent}) => {
                  if (!enterTakesOnlyMatch || !query.trim()) return;
                  if (key === 'Enter' && !isComposing(nativeEvent)) pressOnlyOption(list.current!);
                }}
              />
            }
            onClear={clear}
            fromRow={wasFolded}
          />
        </div>
        {answer?.pending && !answer.failure && (
          <ChoiceBones marked={answer.marked ?? true} label={answer.loading} count={BONES} />
        )}
        {answer?.failure && (
          <FailedLoad size='line' title={answer.failed} failure={answer.failure} />
        )}
        {instead}
        {!instead && !answer?.pending && !answer?.failure && (
          <Combobox.Empty data-no-matches className='pt-2 empty:hidden'>
            {answered ? (
              <NoMatches
                size='section'
                searched={{query: answered, what}}
                help={help}
                onClear={hasOwnStep ? undefined : clear}
              />
            ) : (
              empty && <EmptyText title={empty} />
            )}
          </Combobox.Empty>
        )}
        {inRoom(
          <Combobox.List
            aria-label={label}
            data-ends-in-rows
            className={cn(
              'outline-none',
              wasFolded && 'transition-opacity duration-change motion-safe:starting:opacity-0',
            )}
          >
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
          </Combobox.List>,
        )}
      </div>
    </Combobox.Root>
  );
}

const searchedText = ({label, keywords}: SearchItem) => (keywords ? `${label} ${keywords}` : label);
const startsWord = (item: SearchItem, query: string) => matchesWordStart(searchedText(item), query);

function pressOnlyOption(list: HTMLElement) {
  const options = list.querySelectorAll<HTMLElement>('[role="option"]');
  const [only] = options;
  if (options.length === 1 && only && !only.hasAttribute('data-highlighted')) only.click();
}

const keepsLineRoom = (line: HTMLElement | null) => {
  if (!line) return;
  const list = line.closest<HTMLElement>('[data-search-list]')!;
  const observer = new ResizeObserver(() =>
    list.style.setProperty('--line-room', `${line.offsetHeight}px`),
  );
  observer.observe(line);
  return () => observer.disconnect();
};

// Base UI: scrolls the list's scroll area to the top on every typed letter.
function useKeptPlace(query: string, keeps: boolean) {
  const list = useRef<HTMLDivElement>(null);
  const place = useRef<{scroller: HTMLElement; top: number; height: number} | null>(null);
  useEffect(() => {
    const self = list.current;
    const scroller = keeps && self ? scrollerOf(self) : null;
    if (!self || !scroller) return;
    const remember = () => {
      place.current = {scroller, top: scroller.scrollTop, height: self.offsetHeight};
    };
    const observer = new ResizeObserver(remember);
    observer.observe(self);
    scroller.addEventListener('scroll', remember, {passive: true});
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', remember);
    };
  }, [keeps]);
  useLayoutEffect(() => {
    const self = list.current;
    const kept = place.current;
    if (!self || !kept) return;
    self.style.minHeight = query ? `${kept.height}px` : '';
    const field = self.firstElementChild!;
    const stuckAt = parseFloat(getComputedStyle(field).top) || 0;
    const listTop =
      kept.scroller.scrollTop +
      self.getBoundingClientRect().top -
      kept.scroller.getBoundingClientRect().top;
    kept.scroller.scrollTop = Math.min(kept.top, listTop - stuckAt);
  }, [query]);
  return list;
}
