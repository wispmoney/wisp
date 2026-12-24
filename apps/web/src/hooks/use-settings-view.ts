import {useLocation} from '@tanstack/react-router';

const SETTINGS_SECTION_KEYS = [
  'profile',
  'security',
  'data',
  'appearance',
  'notifications',
  'categories',
  'tags',
  'integrations',
] as const;
export type SettingsSectionKey = (typeof SETTINGS_SECTION_KEYS)[number];
export type SettingsView = SettingsSectionKey | 'index';

export const isSettingsView = (value: unknown): value is SettingsView =>
  value === 'index' || SETTINGS_SECTION_KEYS.includes(value as SettingsSectionKey);

export function validateSettingsSearch(search: Record<string, unknown>): {settings?: SettingsView} {
  return isSettingsView(search.settings) ? {settings: search.settings} : {};
}

export function useSettingsView() {
  return useLocation({select: (location) => validateSettingsSearch(location.search).settings});
}
