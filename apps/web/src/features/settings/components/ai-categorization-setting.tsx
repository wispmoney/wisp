import {useCurrentAccount} from '@/hooks/use-current-account';

import {useUpdateAiCategorization} from '../api/use-patch-account';
import {AiAllowanceRow} from './ai-allowance-row';
import {SettingsGroup, SettingsList, SettingsSwitchRow} from './settings-group';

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
        <SettingsSwitchRow
          label='Categorize with AI'
          value={
            on
              ? 'Wisp sends new transactions to the AI to choose their category.'
              : "Off. You choose each new transaction's category in To check."
          }
          checked={on}
          disabled={isPending}
          onCheckedChange={updateAiCategorization}
          data-testid='ai-categorization-switch'
        />
        {on && <AiAllowanceRow />}
      </SettingsList>
    </SettingsGroup>
  );
}
