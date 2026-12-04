import {TAG_NAME_MAX_LENGTH, type TagWithCount, nextTagColor} from '@wisp/contracts';
import {Check, Plus} from 'lucide-react';
import {useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';

import {useGetTags} from '../api/use-notes-and-tags';
import {TAG_COLOR_META} from '../utils/tag-color-meta';
import {TagDot} from './tag-pill';

/**
 * The owner's tags under a search box, each with its transaction count. With `onCreate`, typing a name no tag has
 * offers to create it. With `selectedIds`, picked tags show a check and picking one again takes it off. `sheet` fills
 * a phone sheet's height.
 */
export function TagPicker({
  selectedIds,
  excludeId,
  onPick,
  onCreate,
  sheet = false,
}: {
  selectedIds?: readonly string[];
  excludeId?: string;
  onPick: (tag: TagWithCount) => void;
  onCreate?: (name: string) => void;
  sheet?: boolean;
}) {
  const {tags, isError, error, refetch} = useGetTags();
  const [search, setSearch] = useState('');
  const name = search.trim();
  const exists = tags?.some((tag) => tag.name.toLowerCase() === name.toLowerCase());

  if (isError)
    return (
      <LoadErrorState
        size='section'
        className='px-3'
        title="Couldn't load tags"
        error={error}
        onRetry={refetch}
      />
    );

  const list = (
    <CommandList
      className={cn(
        'max-h-none',
        // A plain scroller in a sheet: the drawer tells a scroll from a drag down by it.
        sheet ? 'min-h-0 flex-1 overscroll-contain p-1' : 'overflow-visible',
      )}
    >
      {!tags ? (
        <CommandEmpty>Loading tags…</CommandEmpty>
      ) : !onCreate ? (
        <CommandEmpty>No tags found.</CommandEmpty>
      ) : (
        !name && <CommandEmpty>Type a name to create a tag.</CommandEmpty>
      )}
      <CommandGroup>
        {onCreate && name && tags && !exists && (
          // Always listed while typed: its value matches whatever is typed.
          <CommandItem
            value={`create ${name}`}
            keywords={[name]}
            onSelect={() => {
              onCreate(name);
              setSearch('');
            }}
            className='gap-3 text-primary'
          >
            <span className='grid size-6 shrink-0 place-items-center rounded-full border border-dashed'>
              <Plus aria-hidden='true' className='size-3.5' />
            </span>
            <span className='min-w-0 flex-1 wrap-anywhere'>{`Create "${name}"`}</span>
            <TagDot color={nextTagColor(tags.map((tag) => tag.color))} className='size-2.5' />
          </CommandItem>
        )}
        {tags
          ?.filter((tag) => tag.id !== excludeId)
          .map((tag) => {
            const on = selectedIds?.includes(tag.id);
            return (
              <CommandItem
                key={tag.id}
                value={tag.id}
                keywords={[tag.name]}
                onSelect={() => onPick(tag)}
                className='gap-3'
              >
                {selectedIds ? (
                  <span
                    className={cn(
                      'grid size-6 shrink-0 place-items-center rounded-full border transition-colors',
                      on ? 'border-transparent bg-(--tag) text-on-tag' : 'border-input',
                      TAG_COLOR_META[tag.color].className,
                    )}
                  >
                    {on ? (
                      <Check aria-hidden='true' className='size-3.5' strokeWidth={3} />
                    ) : (
                      <TagDot color={tag.color} className='size-2.5' />
                    )}
                  </span>
                ) : (
                  <TagDot color={tag.color} className='size-2.5' />
                )}
                <span className='min-w-0 flex-1 wrap-anywhere'>{tag.name}</span>
                {/* Out of the option's name, which is the tag's name alone. */}
                <span aria-hidden='true' className='numeric text-body-small text-muted-foreground'>
                  {tag.transactionCount.toLocaleString()}
                </span>
              </CommandItem>
            );
          })}
      </CommandGroup>
    </CommandList>
  );

  return (
    <Command className={cn('bg-transparent', sheet && 'min-h-0 flex-1')}>
      <div
        className={cn(
          sheet &&
            'border-b p-3 **:[[cmdk-input-wrapper]]:h-11 **:[[cmdk-input-wrapper]]:rounded-full **:[[cmdk-input-wrapper]]:border-0 **:[[cmdk-input-wrapper]]:bg-muted',
        )}
      >
        <CommandInput
          placeholder={onCreate ? 'Search or create a tag…' : 'Search tags…'}
          value={search}
          onValueChange={setSearch}
          maxLength={TAG_NAME_MAX_LENGTH}
        />
      </div>
      {sheet ? (
        list
      ) : (
        <ScrollArea
          type='auto'
          className='grid [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:max-h-64'
        >
          {list}
        </ScrollArea>
      )}
    </Command>
  );
}
