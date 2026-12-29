import {CircleHelp, Plus, Settings, Shapes, Tag} from 'lucide-react';

import {useAddData} from '@/features/add-data/use-add-data';
import {ADD_DATA_PATH} from '@/features/add-data/utils/add-data-address';
import {SearchPanel, type SearchPanelProps} from '@/features/quick-search/components/search-panel';
import type {FoundPage} from '@/features/quick-search/utils/find-pages';
import {IMPORTS_WORD, SETTINGS_SECTIONS} from '@/features/settings/sections';

import {NAV_ITEMS} from './nav-items';

const SETTINGS = 'Settings';

const PAGES: FoundPage[] = [
  ...NAV_ITEMS.map(({label, to, icon}) => ({label, to, icon})),
  {label: 'Categories', to: '/transactions', search: {organize: 'categories'}, icon: Shapes},
  {label: 'Tags', to: '/transactions', search: {organize: 'tags'}, icon: Tag},
  {label: 'Add data', to: ADD_DATA_PATH, icon: Plus},
  {label: SETTINGS, to: '/settings', icon: Settings},
  ...SETTINGS_SECTIONS.map(({label, to, icon, alsoFoundBy}) => ({
    label,
    to,
    icon,
    isIn: SETTINGS,
    alsoFoundBy,
  })),
  {label: 'Help', to: '/help', icon: CircleHelp},
];

const PAGES_WITHOUT_IMPORTS = PAGES.map((page) => ({
  ...page,
  alsoFoundBy: page.alsoFoundBy?.filter((words) => words !== IMPORTS_WORD),
}));

export function QuickSearch(props: SearchPanelProps) {
  const {importOn, importSettled} = useAddData();
  const isImportOff = importSettled && !importOn;
  return <SearchPanel {...props} pages={isImportOff ? PAGES_WITHOUT_IMPORTS : PAGES} />;
}
