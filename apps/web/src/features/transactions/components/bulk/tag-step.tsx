import type {Tag} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {useNotice} from '@/components/core/use-notice';
import {LoadErrorState} from '@/components/shared/state-message';
import {tagSaveFailure, useCreateTag, useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagDot} from '@/features/banking/components/tag-pill';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';

import {type BulkDraft, alreadyTagged} from './bulk-draft';
import {Scope} from './scope';

const COULD_NOT_CREATE = "Couldn't create the tag. Try again.";

export function BulkTagStep({draft, onChoose}: {draft: BulkDraft; onChoose: (tag: Tag) => void}) {
  const {tags, isError, error, refetch} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const [failure, setFailure] = useState<{name: string; text: string} | null>(null);
  const notice = useNotice();
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const name = query.trim();
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your tags"
        error={error}
        onRetry={() => refetch()}
      />
    );
  const matches = (tags ?? []).filter((tag) => tag.name.toLowerCase().includes(name.toLowerCase()));
  const exists = matches.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const tagged = draft.tag ? alreadyTagged(draft, draft.tag) : 0;
  const create = async () => {
    setFailure(null);
    try {
      onChoose(await createTag({name}));
    } catch (caught) {
      if (isReportedElsewhere(caught)) return;
      const text = tagSaveFailure(caught, COULD_NOT_CREATE)!;
      if (isShown.current) setFailure({name, text});
      else notice(text);
    }
  };
  const failed = failure?.name === name ? failure.text : null;
  const isRetry = failed === COULD_NOT_CREATE;
  return (
    <div className='flex flex-col gap-2'>
      <Scope
        draft={draft}
        note={
          tagged > 0
            ? `${tagged.toLocaleString()} already ${tagged === 1 ? 'has' : 'have'} this tag`
            : null
        }
      />
      <SearchList
        label='Find or add a tag'
        items={matches.map((tag) => ({
          value: tag.id,
          label: tag.name,
          mark: <TagDot color={tag.color} />,
        }))}
        empty={name ? 'No tag with this name yet' : 'No tags yet'}
        value={draft.tag?.id ?? null}
        onQueryChange={setQuery}
        onValueChange={(id) => onChoose(tags!.find((tag) => tag.id === id)!)}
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
