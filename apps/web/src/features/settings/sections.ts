import {
  Bell,
  Database,
  Layers,
  type LucideIcon,
  Plug,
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

export const PROFILE_SECTION = section('profile', 'Profile', UserRound, [
  'Email',
  'Currency',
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
      section('data', 'Your data', Database, ['Export', 'Delete account', 'Imports']),
    ],
  },
  {
    label: 'App',
    sections: [
      section('appearance', 'Appearance', SunMoon, [
        'Theme',
        'Dark mode',
        'Hide amounts',
        'Vibration',
        'Home screen',
      ]),
      section('notifications', 'Notifications', Bell),
      section('categorization', 'Categorization', Layers, ['Categories', 'AI']),
      section('integrations', 'Integrations', Plug, [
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
