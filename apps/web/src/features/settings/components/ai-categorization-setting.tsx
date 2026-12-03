import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';
import {useState} from 'react';
import {toast} from 'sonner';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {CURRENT_ACCOUNT_KEY, useCurrentAccount} from '@/hooks/use-current-account';
import {HttpError, api, wasToasted} from '@/utils/api';

import {SettingsGroup, SettingsList, SettingsSwitchRow} from './settings-group';

function useSetAiCategorization() {
  const queryClient = useQueryClient();
  return useMutation<Account, HttpError, boolean>({
    mutationFn: (aiCategorizationEnabled) =>
      api.patch<Account>('/accounts/me', {
        aiCategorizationEnabled,
      } satisfies AccountUpdateRequest),
    onSuccess: (account) => queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account),
    onError: (error) => {
      if (!wasToasted(error)) toast.error("Couldn't save the setting. Try again.");
    },
  });
}

/** The owner's switch for AI categorization; turning it off asks first, in place. */
export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const setAi = useSetAiCategorization();
  const [confirmingOff, setConfirmingOff] = useState(false);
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
              ? 'Wisp sends new transactions to the AI to pick their category.'
              : 'Off. New transactions go to To check for you to choose a category.'
          }
          checked={on && !confirmingOff}
          disabled={setAi.isPending}
          onCheckedChange={(checked) => {
            if (checked) {
              setConfirmingOff(false);
              if (!on) setAi.mutate(true);
            } else setConfirmingOff(true);
          }}
          data-testid='ai-categorization-switch'
        />
        {confirmingOff && (
          <div
            role='group'
            aria-label='Turn off AI categorization'
            className='grid gap-3 px-4 py-3'
            data-testid='ai-categorization-confirm'
          >
            <p className='text-body-small text-muted-foreground'>
              Transactions you import from now on aren&apos;t sent to the AI. They go to To check,
              and you choose each category. Wisp still recognizes own transfers and exchanges, and
              categories already given stay. Reading a new file&apos;s columns and finding merchant
              logos still use the AI.
            </p>
            <div className='flex flex-col gap-2 sm:flex-row'>
              <Button
                type='button'
                variant='destructive'
                disabled={setAi.isPending}
                onClick={() => setAi.mutate(false, {onSuccess: () => setConfirmingOff(false)})}
              >
                {setAi.isPending ? <PendingLabel>Turning off…</PendingLabel> : 'Turn off'}
              </Button>
              <Button
                type='button'
                variant='outline'
                disabled={setAi.isPending}
                onClick={() => setConfirmingOff(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </SettingsList>
    </SettingsGroup>
  );
}
