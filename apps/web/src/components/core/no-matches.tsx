import type {ReactNode} from 'react';

import {type Searched, noMatchesTitle} from '@/utils/no-matches-title';

import {Button} from './button';
import {EmptyText} from './empty-text';

export const SPELLING = 'Check the spelling, or try a shorter word.';

type NoMatchesProps = {
  size: 'page' | 'section';
  searched: Searched;
  help?: ReactNode;
  onClear?: () => void;
  step?: ReactNode;
};

export function NoMatches({size, searched, help, onClear, step}: NoMatchesProps) {
  const steps =
    step ??
    (onClear && (
      <Button variant='text' onClick={onClear}>
        Clear search
      </Button>
    ));
  return (
    <EmptyText
      size={size}
      title={<span className='line-clamp-3'>{noMatchesTitle(searched)}</span>}
      detail={help}
      step={steps && <div className='flex max-w-full flex-wrap gap-x-6'>{steps}</div>}
    />
  );
}
