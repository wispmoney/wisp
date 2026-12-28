import {z} from 'zod';

import type {SettingsSectionKey} from '../sections';

const FORM_SECTIONS = {
  'change-name': 'profile',
  'change-email': 'profile',
  'change-month-start': 'profile',
  'change-password': 'security',
  'two-factor': 'security',
  'two-factor-off': 'security',
  'export-data': 'data',
  'delete-account': 'data',
  'new-tag': 'tags',
  'edit-tag': 'tags',
  'merge-tag': 'tags',
  'new-token': 'integrations',
} as const satisfies Record<string, SettingsSectionKey>;

export type SettingsFormName = keyof typeof FORM_SECTIONS;

export const settingsSearchSchema = z.object({
  form: z
    .enum(Object.keys(FORM_SECTIONS) as SettingsFormName[])
    .optional()
    .catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  days: z.literal([30, 90, 365]).optional().catch(undefined),
});

export type SettingsSearch = z.infer<typeof settingsSearchSchema>;
export type OpenedForm = SettingsSearch & {form: SettingsFormName};

export const openedForm = (
  {form, ...search}: SettingsSearch,
  section: SettingsSectionKey | undefined,
): OpenedForm | undefined =>
  form && FORM_SECTIONS[form] === section ? {form, ...search} : undefined;
