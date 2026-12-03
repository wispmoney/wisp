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
            Wisp sends each new transaction to an AI service, which picks its category. The{' '}
            <a href='/privacy' target='_blank' rel='noreferrer' className={TEXT_LINK}>
              privacy notice
            </a>{' '}
            says which service, where it is, and what transactions can reveal about you.
          </p>
        ) : (
          <p>AI categorization is off.</p>
        )}
        <p>
          When Wisp reads a file it doesn&apos;t know, it sends a masked sample of the file to the
          AI. Finding merchant logos sends merchant names. You can turn AI categorization{' '}
          {categorizing ? 'off' : 'on'} in Settings, under Categories.
        </p>
      </AlertDescription>
    </Alert>
  );
}
