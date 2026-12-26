import {useEffect, useEffectEvent, useRef} from 'react';

import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {scrollerOf} from '@/utils/scroller-of';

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

function ListEdge({shown, onNear}: {shown: number; onNear: () => void}) {
  const edge = useRef<HTMLSpanElement>(null);
  const near = useEffectEvent(onNear);
  useEffect(() => {
    const node = edge.current!;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) near();
      },
      {root: scrollerOf(node), rootMargin: AHEAD},
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown]);
  return <span ref={edge} aria-hidden className='-mt-px block h-px' />;
}

const LIST_END = 'font-text text-detail text-ink-quiet';

function AllShown({total, noun}: {total: number; noun: string}) {
  return (
    <p className='pt-5 text-center'>
      All {total.toLocaleString()} {noun}
    </p>
  );
}

type LoadedListEndProps = {
  shown: number;
  total: number;
  noun: string;
  onMore: () => void;
};

export function LoadedListEnd({shown, total, noun, onMore}: LoadedListEndProps) {
  return (
    <div data-list-end className={LIST_END}>
      {shown < total && <ListEdge shown={shown} onNear={onMore} />}
      {shown >= total && total > ROWS_AT_ONCE && <AllShown total={total} noun={noun} />}
    </div>
  );
}

export function ListEnd({pages, loaded, total, pageSize, noun, cells, failure}: ListEndProps) {
  const {hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage} = pages;
  const waiting = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;
  return (
    <div data-list-end className={LIST_END}>
      {waiting && <ListEdge shown={loaded} onNear={() => void fetchNextPage()} />}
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
      {!hasNextPage && total > pageSize && <AllShown total={total} noun={noun} />}
    </div>
  );
}
