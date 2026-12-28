import {
  Bell,
  Blocks,
  Database,
  type LucideIcon,
  Shapes,
  ShieldCheck,
  SunMoon,
  UserRound,
} from 'lucide-react';

export type SettingsSectionKey =
  | 'profile'
  | 'security'
  | 'data'
  | 'appearance'
  | 'notifications'
  | 'categorization'
  | 'integrations';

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

export const PROFILE_SECTION = section('profile', 'Profile', UserRound);

export const SETTINGS_GROUPS: readonly {label: string; sections: readonly SettingsSection[]}[] = [
  {
    label: 'Account',
    sections: [
      section('security', 'Security', ShieldCheck),
      section('data', 'Your data', Database),
    ],
  },
  {
    label: 'App',
    sections: [
      section('appearance', 'Appearance', SunMoon),
      section('notifications', 'Notifications', Bell),
      section('categorization', 'Categorization', Shapes),
      section('integrations', 'Connected apps', Blocks),
    ],
  },
];

export const SETTINGS_SECTIONS = [
  PROFILE_SECTION,
  ...SETTINGS_GROUPS.flatMap(({sections}) => sections),
];

export const sectionAt = (pathname: string) =>
  SETTINGS_SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
