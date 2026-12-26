import {z} from 'zod';

const FORMS = [
  'change-name',
  'change-email',
  'change-password',
  'two-factor',
  'new-tag',
  'edit-tag',
  'merge-tag',
  'new-token',
] as const;

export type SettingsFormName = (typeof FORMS)[number];

export const settingsSearchSchema = z.object({
  form: z.enum(FORMS).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  days: z.literal([30, 90, 365]).optional().catch(undefined),
});

export type SettingsSearch = z.infer<typeof settingsSearchSchema>;
export type OpenedForm = SettingsSearch & {form: SettingsFormName};
