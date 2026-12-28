import {
  Bell,
  Blocks,
  Database,
  type LucideIcon,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';

export type SettingsSectionKey =
  'preferences' | 'login' | 'notifications' | 'categorization' | 'integrations' | 'data';

export type SettingsSection = {
  key: SettingsSectionKey;
  to: `/settings/${SettingsSectionKey}`;
  label: string;
  icon: LucideIcon;
};

const section = (key: SettingsSectionKey, label: string, icon: LucideIcon): SettingsSection => ({
  key,
  to: `/settings/${key}`,
  label,
  icon,
});

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  section('preferences', 'Preferences', SlidersHorizontal),
  section('login', 'Login and security', ShieldCheck),
  section('notifications', 'Notifications', Bell),
  section('categorization', 'Categorization', Shapes),
  section('integrations', 'Connected apps', Blocks),
  section('data', 'Your data', Database),
];

export const FIRST_SECTION = '/settings/preferences';

export const sectionAt = (pathname: string) =>
  SETTINGS_SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
