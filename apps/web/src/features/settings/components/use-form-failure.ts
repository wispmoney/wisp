import {useFormFailure as useFailureOfForm} from '@/hooks/use-form-failure';

import {useSettingsForm} from './use-settings-form';

export type FormFailure = Pick<ReturnType<typeof useFormFailure>, 'inPlace' | 'attempt'>;

export function useFormFailure(
  messages: Parameters<typeof useFailureOfForm>[0],
  entered: unknown,
  textOf?: (error: unknown) => string,
) {
  const {isLive} = useSettingsForm();
  return useFailureOfForm(messages, entered, {isLive, textOf});
}
