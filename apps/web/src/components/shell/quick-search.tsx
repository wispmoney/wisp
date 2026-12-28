import {CircleHelp, Plus, Settings, Shapes, Tag} from 'lucide-react';

import {ADD_DATA_PATH} from '@/features/add-data/utils/add-data-address';
import {SearchPanel, type SearchPanelProps} from '@/features/quick-search/components/search-panel';
import type {FoundPage} from '@/features/quick-search/utils/find-pages';
import {SETTINGS_SECTIONS, type SettingsSectionKey} from '@/features/settings/sections';

import {NAV_ITEMS} from './nav-items';

const SETTINGS = 'Settings';

const SECTION_WORDS: Partial<Record<SettingsSectionKey, readonly string[]>> = {
  profile: ['Email', 'Currency'],
  security: ['Password', 'Two-factor'],
  data: ['Export', 'Delete account'],
  appearance: ['Theme', 'Dark mode'],
  categorization: ['Categories', 'AI'],
};

const PAGES: FoundPage[] = [
  ...NAV_ITEMS.map(({label, to, icon}) => ({label, to, icon})),
  {label: 'Categories', to: '/transactions', search: {organize: 'categories'}, icon: Shapes},
  {label: 'Tags', to: '/transactions', search: {organize: 'tags'}, icon: Tag},
  {label: 'Add data', to: ADD_DATA_PATH, icon: Plus},
  {label: SETTINGS, to: '/settings', icon: Settings},
  ...SETTINGS_SECTIONS.map(({key, label, to, icon}) => ({
    label,
    to,
    icon,
    isIn: SETTINGS,
    alsoFoundBy: SECTION_WORDS[key],
  })),
  {label: 'Help', to: '/help', icon: CircleHelp},
];

export const QuickSearch = (props: SearchPanelProps) => <SearchPanel {...props} pages={PAGES} />;
