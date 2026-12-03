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

export type SettingsSection = {
  to:
    | '/settings/profile'
    | '/settings/security'
    | '/settings/notifications'
    | '/settings/categories'
    | '/settings/tags'
    | '/settings/data'
    | '/settings/appearance'
    | '/settings/integrations';
  label: string;
  icon: LucideIcon;
};

const profile: SettingsSection = {to: '/settings/profile', label: 'Profile', icon: UserRound};
const security: SettingsSection = {to: '/settings/security', label: 'Security', icon: ShieldCheck};
const appearance: SettingsSection = {
  to: '/settings/appearance',
  label: 'Appearance',
  icon: SunMoon,
};
const notifications: SettingsSection = {
  to: '/settings/notifications',
  label: 'Notifications',
  icon: Bell,
};
const categories: SettingsSection = {to: '/settings/categories', label: 'Categories', icon: Shapes};
const tags: SettingsSection = {to: '/settings/tags', label: 'Tags', icon: Tag};
const integrations: SettingsSection = {
  to: '/settings/integrations',
  label: 'Integrations',
  icon: Plug,
};
const data: SettingsSection = {to: '/settings/data', label: 'Your data', icon: Database};

export type UpcomingSettingsSection = {label: string; icon: LucideIcon; upcoming: true};

export type SettingsGroup = {
  label: string;
  sections: readonly (SettingsSection | UpcomingSettingsSection)[];
};

/** Settings in list order, grouped by what they're about. A section joins the list when its feature ships. */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    label: 'Account',
    sections: [profile, security, data, {label: 'Billing', icon: CreditCard, upcoming: true}],
  },
  {label: 'App', sections: [appearance, notifications, categories, tags, integrations]},
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] = SETTINGS_GROUPS.flatMap((group) =>
  group.sections.filter((section): section is SettingsSection => !('upcoming' in section)),
);

export function settingsSectionAt(pathname: string) {
  return SETTINGS_SECTIONS.find(
    (section) => pathname === section.to || pathname.startsWith(`${section.to}/`),
  );
}
