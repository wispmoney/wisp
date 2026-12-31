import type {FetchStatus} from '@tanstack/react-query';
import {type ReactNode, useEffect, useEffectEvent, useRef} from 'react';

import {overflowingScrollerOf} from '@/utils/scroller-of';

import {Button} from './button';
import {onContentMoved} from './moved-content';
import {RowBones} from './row-bones';

export type NextPages = {
  hasNextPage: boolean;
  fetchStatus: FetchStatus;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

type ListEndProps = {
  pages: NextPages;
  loaded: number;
  noun: string;
  bones?: ReactNode;
  failure: string | null;
};

const AHEAD = '0px 0px 800px 0px';

type ListEdgeProps = {shown: number; isWatched?: boolean; onNear: () => void};

function ListEdge({shown, isWatched = true, onNear}: ListEdgeProps) {
  const edge = useRef<HTMLSpanElement>(null);
  const near = useEffectEvent(onNear);
  useEffect(() => {
    const node = edge.current;
    if (!node || !isWatched) return;
    let observer: IntersectionObserver | undefined;
    const watch = () => {
      observer?.disconnect();
      const root = overflowingScrollerOf(node);
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries[entries.length - 1]?.isIntersecting) return;
          if (overflowingScrollerOf(node) === root) near();
          else watch();
        },
        {root, rootMargin: AHEAD},
      );
      observer.observe(node);
    };
    watch();
    window.addEventListener('resize', watch);
    const stopListening = onContentMoved(watch);
    return () => {
      stopListening();
      window.removeEventListener('resize', watch);
      observer?.disconnect();
    };
  }, [shown, isWatched]);
  return <span ref={edge} aria-hidden className='block h-px' />;
}

type LoadedListEndProps = {shown: number; total: number; onMore: () => void};

export function LoadedListEnd({shown, total, onMore}: LoadedListEndProps) {
  return (
    shown < total && (
      <div className='-mt-px'>
        <ListEdge shown={shown} onNear={onMore} />
      </div>
    )
  );
}

export function ListEnd({
  pages,
  loaded,
  noun,
  bones = <RowBones count={2} />,
  failure,
}: ListEndProps) {
  const {hasNextPage, fetchStatus, isFetchingNextPage, isFetchNextPageError, fetchNextPage} = pages;
  const waiting = hasNextPage && fetchStatus === 'idle' && !isFetchNextPageError;
  const isComing = hasNextPage && fetchStatus === 'fetching' && !isFetchNextPageError;
  return (
    <div data-list-end className='font-text text-detail text-ink-quiet'>
      {hasNextPage && (
        <ListEdge shown={loaded} isWatched={waiting} onNear={() => void fetchNextPage()} />
      )}
      {(isFetchingNextPage || isComing) && bones}
      <p role='status' className='sr-only'>
        {isFetchingNextPage && `Loading more ${noun}`}
      </p>
      {isFetchNextPageError && (
        <div role='alert' className='flex flex-col items-center gap-1 pt-4 text-center'>
          {failure && <p className='text-balance'>{failure}</p>}
          <Button variant='text' onClick={() => void fetchNextPage()}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
