import {Search} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';

import {useQuickSearch} from '../use-quick-search';
import {searchKeys} from '../utils/search-keys';

export function SearchButton() {
  const {open, preload} = useQuickSearch();
  return (
    <IconButton
      label='Search'
      icon={<Search />}
      aria-haspopup='dialog'
      aria-keyshortcuts={searchKeys()}
      onPointerEnter={preload}
      onFocus={preload}
      onClick={(event) => open(event.currentTarget)}
    />
  );
}
