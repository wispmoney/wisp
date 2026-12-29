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
  alsoFoundBy: readonly string[];
};

const section = (
  key: SettingsSectionKey,
  label: string,
  icon: LucideIcon,
  alsoFoundBy: readonly string[] = [],
): SettingsSection => ({
  key,
  to: `/settings/${key}`,
  label,
  icon,
  alsoFoundBy,
});

export const IMPORTS_WORD = 'Imports';

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  section('preferences', 'Preferences', SlidersHorizontal, [
    'Main currency',
    'Month start',
    'Time zone',
    'Theme',
    'Dark mode',
    'Hide amounts',
  ]),
  section('login', 'Login and security', ShieldCheck, [
    'Email',
    'Password',
    'Two-factor',
    'Devices',
    'Sessions',
    'Log out other devices',
  ]),
  section('notifications', 'Notifications', Bell),
  section('categorization', 'Categorization', Shapes, ['AI']),
  section('integrations', 'Connected apps', Blocks, [
    'Access token',
    'Claude',
    'ChatGPT',
    'AI tool',
  ]),
  section('data', 'Your data', Database, ['Export', 'Delete account', IMPORTS_WORD]),
];

export const FIRST_SECTION = '/settings/preferences';

export const sectionAt = (pathname: string) =>
  SETTINGS_SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
