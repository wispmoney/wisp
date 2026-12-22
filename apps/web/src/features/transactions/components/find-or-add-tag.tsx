import type {Tag} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedRead} from '@/components/core/failed-read';
import {SearchList} from '@/components/core/search-list';
import {loadFailureText} from '@/components/shared/load-failure';
import {tagSaveFailure, useCreateTag, useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagDot} from '@/features/banking/components/tag-pill';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';

const CREATE_FAILURE = "Couldn't create the tag. Try again.";

type FindOrAddTagProps = {
  onCreated: (tag: Tag) => void;
  isShown: () => boolean;
  onUnseenFailure: (name: string, text: string) => void;
} & (
  | {multiple: true; value: string[]; onValueChange: (ids: string[]) => void}
  | {multiple?: false; value: string | null; onValueChange: (id: string) => void}
);

export function FindOrAddTag({onCreated, isShown, onUnseenFailure, ...choice}: FindOrAddTagProps) {
  const {tags, isError, error, refetch} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const typed = useRef('');
  const [failure, setFailure] = useState<{name: string; text: string} | null>(null);
  const name = query.trim();
  if (isError)
    return (
      <FailedRead
        text={loadFailureText("Couldn't load your tags", error)}
        onRetry={() => refetch()}
      />
    );
  const items = (tags ?? [])
    .filter((tag) => tag.name.toLowerCase().includes(name.toLowerCase()))
    .map((tag) => ({value: tag.id, label: tag.name, mark: <TagDot color={tag.color} />}));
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
  return (
    <div className='relative flex flex-col gap-2'>
      <SearchList
        label='Find or add a tag'
        items={items}
        empty={name ? 'No tag with this name yet' : 'No tags yet'}
        onQueryChange={(next) => {
          typed.current = next.trim();
          setQuery(next);
        }}
        {...choice}
      />
      {name && !exists && tags && (
        <Button
          variant='text'
          className='mx-0 self-start'
          icon={<Plus />}
          busy={isPending}
          disabled={!online}
          onClick={() => void create()}
        >
          {isRetry ? "Couldn't add · Try again" : `Add "${name}"`}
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
