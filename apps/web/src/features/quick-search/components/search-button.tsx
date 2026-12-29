import {Search} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';
import {Tooltip} from '@/components/core/tooltip';

import {useQuickSearch} from '../use-quick-search';
import {searchChord, searchKeys} from '../utils/search-keys';

const hasMouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export function SearchButton() {
  const {open, preload} = useQuickSearch();
  return (
    <Tooltip label={`Search, ${searchChord()}`} addsTo={hasMouse} side='bottom'>
      <IconButton
        label='Search'
        icon={<Search />}
        aria-haspopup='dialog'
        aria-keyshortcuts={searchKeys()}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={(event) => open(event.currentTarget)}
      />
    </Tooltip>
  );
}
