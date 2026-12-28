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
};

export const PROFILE_SECTION: SettingsSection = {
  key: 'profile',
  to: '/settings/profile',
  label: 'Profile',
  icon: UserRound,
};
const security: SettingsSection = {
  key: 'security',
  to: '/settings/security',
  label: 'Security',
  icon: ShieldCheck,
};
const appearance: SettingsSection = {
  key: 'appearance',
  to: '/settings/appearance',
  label: 'Appearance',
  icon: SunMoon,
};
const notifications: SettingsSection = {
  key: 'notifications',
  to: '/settings/notifications',
  label: 'Notifications',
  icon: Bell,
};
const categorization: SettingsSection = {
  key: 'categorization',
  to: '/settings/categorization',
  label: 'Categorization',
  icon: Layers,
};
const integrations: SettingsSection = {
  key: 'integrations',
  to: '/settings/integrations',
  label: 'Integrations',
  icon: Plug,
};
const data: SettingsSection = {
  key: 'data',
  to: '/settings/data',
  label: 'Your data',
  icon: Database,
};

export const SETTINGS_GROUPS: readonly {label: string; sections: readonly SettingsSection[]}[] = [
  {label: 'Account', sections: [security, data]},
  {label: 'App', sections: [appearance, notifications, categorization, integrations]},
];

export const SETTINGS_SECTIONS = [
  PROFILE_SECTION,
  ...SETTINGS_GROUPS.flatMap(({sections}) => sections),
];

export const sectionAt = (pathname: string) =>
  SETTINGS_SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
