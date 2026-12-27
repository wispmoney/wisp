import {
  Bell,
  CreditCard,
  Database,
  type LucideIcon,
  Plug,
  Shapes,
  ShieldCheck,
  SunMoon,
  Tag,
  UserRound,
} from 'lucide-react';

export type SettingsSectionKey =
  | 'profile'
  | 'security'
  | 'data'
  | 'plan'
  | 'appearance'
  | 'notifications'
  | 'categories'
  | 'tags'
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
const categories: SettingsSection = {
  key: 'categories',
  to: '/settings/categories',
  label: 'Categories',
  icon: Shapes,
};
const tags: SettingsSection = {key: 'tags', to: '/settings/tags', label: 'Tags', icon: Tag};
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

const plan: SettingsSection = {
  key: 'plan',
  to: '/settings/plan',
  label: 'Plan',
  icon: CreditCard,
};

export const SETTINGS_GROUPS: readonly {label: string; sections: readonly SettingsSection[]}[] = [
  {label: 'Account', sections: [security, data, plan]},
  {label: 'App', sections: [appearance, notifications, categories, tags, integrations]},
];

const SECTIONS = [PROFILE_SECTION, ...SETTINGS_GROUPS.flatMap(({sections}) => sections)];

export const sectionAt = (pathname: string) =>
  SECTIONS.find(({to}) => pathname === to || pathname === `${to}/`);
