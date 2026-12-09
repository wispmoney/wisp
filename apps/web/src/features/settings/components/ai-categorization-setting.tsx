import {SwitchRow} from '@/components/shared/switch-row';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {useUpdateAiCategorization} from '../api/use-patch-account';
import {AiAllowanceRow} from './ai-allowance-row';
import {SettingsGroup, SettingsList} from './settings-group';

export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {updateAiCategorization, isPending} = useUpdateAiCategorization();
  const on = currentAccount?.aiCategorizationEnabled !== false;

  return (
    <SettingsGroup
      id='ai-categorization-heading'
      title='AI categorization'
      description='How new transactions get their category.'
    >
      <SettingsList>
        <SwitchRow
          label='Categorize with AI'
          status={
            on
              ? 'Wisp sends new transactions to the AI to choose their category.'
              : 'Off. New transactions stay uncategorized until you choose their category.'
          }
          checked={on}
          disabled={isPending}
          onCheckedChange={updateAiCategorization}
          switchTestId='ai-categorization-switch'
        />
        {on && <AiAllowanceRow />}
      </SettingsList>
    </SettingsGroup>
  );
}
