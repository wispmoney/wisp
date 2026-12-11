import {PropertyList} from '@/components/shared/property-list';
import {SwitchRow} from '@/components/shared/switch-row';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {useUpdateAiCategorization} from '../api/use-patch-account';
import {AiAllowanceRow} from './ai-allowance-row';

export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {updateAiCategorization, isPending} = useUpdateAiCategorization();
  const on = currentAccount?.aiCategorizationEnabled !== false;

  return (
    <>
      <SwitchRow
        id='setting-ai-categorization'
        flush
        label='Categorize with AI'
        status={
          on
            ? 'Wisp sends new transactions to the AI to choose their category.'
            : 'Off. New transactions stay uncategorized until you choose their category.'
        }
        checked={on}
        disabled={isPending}
        onCheckedChange={updateAiCategorization}
        data-testid='ai-categorization-row'
        switchTestId='ai-categorization-switch'
      />
      {on && (
        <PropertyList>
          <AiAllowanceRow />
        </PropertyList>
      )}
    </>
  );
}
