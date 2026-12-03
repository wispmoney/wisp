import {useQuery} from '@tanstack/react-query';
import {Sparkles} from 'lucide-react';

import {Alert, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {TEXT_LINK} from '@/features/support/constants';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {bankImportsQueryOptions} from '../api/use-bank-imports';

/** Before an owner's first import, what the AI is sent and where AI categorization is turned off. */
export function FirstImportAiNotice() {
  const {data} = useQuery(bankImportsQueryOptions);
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  if (data?.imports.length !== 0) return null;
  const categorizing = currentAccount?.aiCategorizationEnabled !== false;

  return (
    <Alert data-testid='first-import-ai-notice'>
      <Sparkles aria-hidden='true' />
      <AlertTitle>What Wisp sends to the AI</AlertTitle>
      <AlertDescription className='grid gap-2'>
        {categorizing ? (
          <p>
            Wisp sends each new transaction to Anthropic, in the United States, so the AI can pick
            its category. Transactions can reveal sensitive information, such as your health or
            religion.
          </p>
        ) : (
          <p>
            AI categorization is off, so your transactions aren&apos;t sent to Anthropic, in the
            United States, to be categorized.
          </p>
        )}
        <p>
          Reading a file Wisp doesn&apos;t know sends its column names and a sample of its rows,
          with every letter and digit replaced except in currency codes and words such as Debit.
          Finding merchant logos sends merchant names and locations.
        </p>
        <p>
          You can turn AI categorization {categorizing ? 'off' : 'on'} in Settings, under
          Categories. Read more in the{' '}
          <a href='/privacy' target='_blank' rel='noreferrer' className={TEXT_LINK}>
            privacy notice
          </a>
          .
        </p>
      </AlertDescription>
    </Alert>
  );
}
