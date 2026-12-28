import {CircleHelp, Plus, Settings, Shapes, Tag} from 'lucide-react';

import {ADD_DATA_PATH} from '@/features/add-data/utils/add-data-address';
import {SearchPanel, type SearchPanelProps} from '@/features/quick-search/components/search-panel';
import type {FoundPage} from '@/features/quick-search/utils/find-pages';
import {PROFILE_SECTION, SETTINGS_GROUPS} from '@/features/settings/sections';

import {NAV_ITEMS} from './nav-items';

const SETTINGS = 'Settings';

const PAGES: FoundPage[] = [
  ...NAV_ITEMS.map(({label, to, icon}) => ({label, to, icon})),
  {label: 'Categories', to: '/transactions', search: {organize: 'categories'}, icon: Shapes},
  {label: 'Tags', to: '/transactions', search: {organize: 'tags'}, icon: Tag},
  {label: 'Add data', to: ADD_DATA_PATH, icon: Plus},
  {label: SETTINGS, to: '/settings', icon: Settings},
  ...[PROFILE_SECTION, ...SETTINGS_GROUPS.flatMap(({sections}) => sections)].map(
    ({label, to, icon}) => ({label, to, icon, isIn: SETTINGS}),
  ),
  {label: 'Help', to: '/help', icon: CircleHelp},
];

export const QuickSearch = (props: SearchPanelProps) => <SearchPanel {...props} pages={PAGES} />;
