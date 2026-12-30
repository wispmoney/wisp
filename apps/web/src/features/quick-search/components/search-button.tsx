import {Search} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';
import {Tooltip} from '@/components/core/tooltip';
import {useFocusOpener} from '@/hooks/use-opener';

import {SEARCH_OPENER, useQuickSearch} from '../use-quick-search';
import {searchChord, searchKeys} from '../utils/search-keys';

const hasMouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export function SearchButton() {
  const {open, preload} = useQuickSearch();
  useFocusOpener();
  return (
    <Tooltip label={`Search, ${searchChord()}`} addsTo={hasMouse} side='bottom'>
      <IconButton
        label='Search'
        data-opener-part={SEARCH_OPENER.part}
        data-report-opener={SEARCH_OPENER.name}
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
