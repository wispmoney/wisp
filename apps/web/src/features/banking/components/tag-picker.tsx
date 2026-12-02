import {TAG_NAME_MAX_LENGTH, type Tag} from '@wisp/contracts';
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

/**
 * The owner's tags under a search box. Typing a name no tag has offers to create it. With `selectedIds`, picked tags
 * show a check and picking one again takes it off.
 */
export function TagPicker({
  selectedIds,
  onPick,
  onCreate,
}: {
  selectedIds?: readonly string[];
  onPick: (tag: Tag) => void;
  onCreate: (name: string) => void;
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

  return (
    <Command className='bg-transparent'>
      <CommandInput
        placeholder='Search or create a tag…'
        value={search}
        onValueChange={setSearch}
        maxLength={TAG_NAME_MAX_LENGTH}
      />
      <ScrollArea
        type='auto'
        className='grid [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:max-h-64'
      >
        <CommandList className='max-h-none overflow-visible'>
          {!name && (
            <CommandEmpty>{tags ? 'Type a name to create a tag.' : 'Loading tags…'}</CommandEmpty>
          )}
          <CommandGroup>
            {tags?.map((tag) => (
              <CommandItem
                key={tag.id}
                value={tag.id}
                keywords={[tag.name]}
                onSelect={() => onPick(tag)}
              >
                <span className='min-w-0 flex-1 truncate'>{tag.name}</span>
                {selectedIds && (
                  <Check
                    aria-hidden='true'
                    className={cn(selectedIds.includes(tag.id) ? 'opacity-100' : 'opacity-0')}
                  />
                )}
              </CommandItem>
            ))}
            {name && tags && !exists && (
              // Always listed while typed: its value matches whatever is typed.
              <CommandItem
                value={`create ${name}`}
                keywords={[name]}
                onSelect={() => onCreate(name)}
              >
                <Plus aria-hidden='true' />
                <span className='min-w-0 truncate'>{`Create "${name}"`}</span>
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </ScrollArea>
    </Command>
  );
}
