import {TAG_NAME_MAX_LENGTH, type TagWithCount} from '@wisp/contracts';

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
import {TagDot} from './tag-pill';

export function TagPicker({
  excludeId,
  onPick,
  sheet = false,
}: {
  excludeId?: string;
  onPick: (tag: TagWithCount) => void;
  sheet?: boolean;
}) {
  const {tags, isError, error, refetch} = useGetTags();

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
        sheet ? 'min-h-0 flex-1 overscroll-contain p-1' : 'overflow-visible',
      )}
    >
      <CommandEmpty>{tags ? 'No tags found.' : 'Loading tags…'}</CommandEmpty>
      <CommandGroup>
        {tags
          ?.filter((tag) => tag.id !== excludeId)
          .map((tag) => (
            <CommandItem
              key={tag.id}
              value={tag.id}
              keywords={[tag.name]}
              onSelect={() => onPick(tag)}
              className='gap-3'
            >
              <TagDot color={tag.color} className='size-2.5' />
              <span className='min-w-0 flex-1 wrap-anywhere'>{tag.name}</span>
              <span aria-hidden='true' className='numeric text-body-small text-muted-foreground'>
                {tag.transactionCount.toLocaleString()}
              </span>
            </CommandItem>
          ))}
      </CommandGroup>
    </CommandList>
  );

  return (
    <Command className={cn('bg-transparent', sheet && 'min-h-0 flex-1')}>
      <CommandInput placeholder='Search tags…' maxLength={TAG_NAME_MAX_LENGTH} />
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
