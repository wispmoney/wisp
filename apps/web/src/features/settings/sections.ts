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

export const PROFILE_SECTION = section('profile', 'Profile', UserRound, [
  'Email',
  'Main currency',
  'Month start',
  'Time zone',
]);

export const SETTINGS_GROUPS: readonly {label: string; sections: readonly SettingsSection[]}[] = [
  {
    label: 'Account',
    sections: [
      section('security', 'Security', ShieldCheck, [
        'Password',
        'Two-factor',
        'Devices',
        'Sessions',
        'Log out other devices',
      ]),
      section('data', 'Your data', Database, ['Export', 'Delete account', IMPORTS_WORD]),
    ],
  },
  {
    label: 'App',
    sections: [
      section('appearance', 'Appearance', SunMoon, ['Theme', 'Dark mode', 'Hide amounts']),
      section('notifications', 'Notifications', Bell),
      section('categorization', 'Categorization', Shapes, ['AI']),
      section('integrations', 'Connected apps', Blocks, [
        'Access token',
        'Claude',
        'ChatGPT',
        'AI tool',
      ]),
    ],
  },
];

export const SETTINGS_SECTIONS = [
  PROFILE_SECTION,
  ...SETTINGS_GROUPS.flatMap(({sections}) => sections),
];

export const sectionAt = (pathname: string) =>
  SETTINGS_SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
