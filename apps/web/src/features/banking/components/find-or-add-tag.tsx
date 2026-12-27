import {TAG_NAME_MAX_LENGTH, type Tag} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';
import {offlineReason} from '@/utils/offline-reason';

import {tagSaveFailure, useCreateTag} from '../api/use-notes-and-tags';
import {useTagOptions} from '../api/use-tag-options';

const CREATE_FAILURE = "Couldn't create the tag. Try again.";

type FindOrAddTagProps = {
  onCreated: (tag: Tag) => void;
  isShown: () => boolean;
  onUnseenFailure: (name: string, text: string) => void;
  noteOnChosen?: {text: string | undefined; room: string[]};
} & (
  | {multiple: true; value: string[]; onValueChange: (ids: string[]) => void}
  | {multiple?: false; value: string | null; onValueChange: (id: string) => void}
);

export function FindOrAddTag({
  onCreated,
  isShown,
  onUnseenFailure,
  noteOnChosen,
  ...choice
}: FindOrAddTagProps) {
  const {tags, options, answer} = useTagOptions();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const typed = useRef('');
  const [failure, setFailure] = useState<{name: string; text: string} | null>(null);
  const name = query.trim();
  const items = options
    .filter(({label}) => label.toLowerCase().includes(name.toLowerCase()))
    .map((item) => ({
      ...item,
      note: item.value === choice.value ? noteOnChosen?.text : undefined,
      noteRoom: noteOnChosen?.room,
    }));
  const exists = tags?.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const create = async () => {
    setFailure(null);
    try {
      onCreated(await createTag({name}));
    } catch (caught) {
      if (isReportedElsewhere(caught)) return;
      const text = tagSaveFailure(caught, CREATE_FAILURE)!;
      if (isShown() && typed.current === name) setFailure({name, text});
      else onUnseenFailure(name, text);
    }
  };
  const failed = failure?.name === name ? failure.text : null;
  const isRetry = failed === CREATE_FAILURE;
  const addLabel = isRetry ? "Couldn't add · Try again" : `Add "${name}"`;
  return (
    <div className='relative flex min-h-tag-list flex-col gap-2'>
      <SearchList
        label='Find or add a tag'
        items={items}
        maxLength={TAG_NAME_MAX_LENGTH}
        empty={name ? 'No tag with this name yet' : 'No tags yet'}
        answer={answer}
        onQueryChange={(next) => {
          typed.current = next.trim();
          setQuery(next);
        }}
        {...choice}
      />
      {name && !exists && tags && (
        <Button
          variant='text'
          className='self-start'
          icon={<Plus />}
          busy={isPending}
          disabled={!online}
          onClick={() => void create()}
        >
          {online ? addLabel : offlineReason('add')}
        </Button>
      )}
      {failed && (
        <p role='alert' className={isRetry ? 'sr-only' : 'text-detail text-negative'}>
          {failed}
        </p>
      )}
    </div>
  );
}
