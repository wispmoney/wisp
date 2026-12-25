import {useEffect, useRef} from 'react';

import {Button} from './button';
import {RowBones} from './row-bones';

export type NextPages = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

type ListEndProps = {
  pages: NextPages;
  loaded: number;
  total: number;
  pageSize: number;
  noun: string;
  cells?: boolean;
  failure: string | null;
};

const AHEAD = '0px 0px 800px 0px';
const SCROLLERS = /(auto|scroll)/;

function scrollerOf(node: HTMLElement) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (SCROLLERS.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

export function ListEnd({pages, loaded, total, pageSize, noun, cells, failure}: ListEndProps) {
  const {hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage} = pages;
  const edge = useRef<HTMLSpanElement>(null);
  const waiting = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;

  useEffect(() => {
    const node = edge.current;
    if (!node || !waiting) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void fetchNextPage();
      },
      {root: scrollerOf(node), rootMargin: AHEAD},
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [waiting, loaded, fetchNextPage]);

  return (
    <div data-list-end className='font-text text-detail text-ink-quiet'>
      {hasNextPage && <span ref={edge} aria-hidden className='block h-px' />}
      {isFetchingNextPage && <RowBones count={2} cells={cells} />}
      <p role='status' className='sr-only'>
        {isFetchingNextPage && `Loading more ${noun}`}
      </p>
      {isFetchNextPageError && (
        <div role='alert' className='flex flex-col items-center gap-1 pt-4 text-center'>
          {failure && <p>{failure}</p>}
          <Button variant='text' onClick={() => void fetchNextPage()}>
            Try again
          </Button>
        </div>
      )}
      {!hasNextPage && total > pageSize && (
        <p className='pt-5 text-center'>
          All {total.toLocaleString()} {noun}
        </p>
      )}
    </div>
  );
}
