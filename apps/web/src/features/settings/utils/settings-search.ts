import {z} from 'zod';

import type {SettingsSectionKey} from '../sections';

const FORM_SECTIONS = {
  'change-email': 'login',
  'change-month-start': 'preferences',
  'change-password': 'login',
  'two-factor': 'login',
  'two-factor-off': 'login',
  'export-data': 'data',
  'delete-account': 'data',
  'new-token': 'integrations',
} as const satisfies Record<string, SettingsSectionKey>;

export type SettingsFormName = keyof typeof FORM_SECTIONS;

export const settingsSearchSchema = z.object({
  form: z
    .enum(Object.keys(FORM_SECTIONS) as SettingsFormName[])
    .optional()
    .catch(undefined),
  days: z.literal([30, 90, 365]).optional().catch(undefined),
});

export type SettingsSearch = z.infer<typeof settingsSearchSchema>;
export type OpenedForm = SettingsSearch & {form: SettingsFormName};

export const openedForm = (
  {form, ...search}: SettingsSearch,
  section: SettingsSectionKey | undefined,
): OpenedForm | undefined =>
  form && FORM_SECTIONS[form] === section ? {form, ...search} : undefined;

export const homeOfForm = (form: SettingsFormName | undefined) =>
  form === undefined ? undefined : (`/settings/${FORM_SECTIONS[form]}` as const);
