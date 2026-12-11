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
  key: SettingsSectionKey;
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

export const SETTINGS_SECTION_KEYS = [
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

const profile: SettingsSection = {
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

export function settingsSection(key: SettingsSectionKey) {
  return SETTINGS_SECTIONS.find((section) => section.key === key)!;
}

export type SettingSearchEntry = {
  label: string;
  section: SettingsSectionKey;
  /** The id of the setting's row, or of its group, which picking the result scrolls to and highlights. */
  anchor: string;
  /** A row Settings shows only for some owners is found only while it is shown. */
  shownWhen?: ConditionalSetting;
};

/** Rows Settings shows only for some owners: bank connection alerts need bank sync and a server that sends push. */
export type ConditionalSetting = 'bank-connection-alerts';

/** What "Search settings" finds: each setting by its row's name. A new setting row adds its entry here. */
export const SETTING_SEARCH_INDEX: readonly SettingSearchEntry[] = [
  {label: 'Name', section: 'profile', anchor: 'setting-name'},
  {label: 'Email', section: 'profile', anchor: 'setting-email'},
  {label: 'Time zone', section: 'profile', anchor: 'setting-time-zone'},
  {label: 'Main currency', section: 'profile', anchor: 'setting-main-currency'},
  {label: 'Password', section: 'security', anchor: 'setting-password'},
  {label: 'Two-factor authentication', section: 'security', anchor: 'setting-two-factor'},
  {label: 'Logged-in devices', section: 'security', anchor: 'setting-devices'},
  {label: 'Imports', section: 'data', anchor: 'setting-imports'},
  {label: 'Export all data', section: 'data', anchor: 'setting-export'},
  {label: 'Delete account', section: 'data', anchor: 'setting-delete-account'},
  {label: 'Theme', section: 'appearance', anchor: 'setting-theme'},
  {label: 'Merchant logos', section: 'appearance', anchor: 'setting-merchant-logos'},
  {label: 'Notifications', section: 'notifications', anchor: 'setting-this-device'},
  {
    label: 'Bank connections',
    section: 'notifications',
    anchor: 'setting-bank-connections',
    shownWhen: 'bank-connection-alerts',
  },
  {label: 'Security emails', section: 'notifications', anchor: 'setting-security-emails'},
  {label: 'Import reminders', section: 'notifications', anchor: 'setting-emails'},
  {label: 'Categorize with AI', section: 'categories', anchor: 'setting-ai-categorization'},
  {label: 'Transactions per category', section: 'categories', anchor: 'setting-category-counts'},
  {label: 'Your tags', section: 'tags', anchor: 'setting-tags'},
  {label: 'Access tokens', section: 'integrations', anchor: 'setting-access-tokens'},
  {label: 'How to connect an AI tool', section: 'integrations', anchor: 'setting-connect-ai-tool'},
];

export function searchSettings(text: string, shown: ReadonlySet<ConditionalSetting>) {
  const query = text.trim().toLowerCase();
  return SETTING_SEARCH_INDEX.filter(
    (entry) =>
      (!entry.shownWhen || shown.has(entry.shownWhen)) && entry.label.toLowerCase().includes(query),
  );
}
