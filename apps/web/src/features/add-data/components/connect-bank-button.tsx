import {useQueryClient} from '@tanstack/react-query';
import {Loader, Plus} from 'lucide-react';
import type {MouseEvent} from 'react';

import {Button} from '@/components/ui/button';
import {supportedBanksQueryOptions} from '@/features/banking/api/use-get-supported-banks';
import {useBankSync} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

const prefetchedBanks = {...supportedBanksQueryOptions, meta: {background: true}};

export function ConnectBankButton({
  onClick,
  isStarting,
  className,
}: {
  onClick: (event: MouseEvent<HTMLElement>) => void;
  isStarting: boolean;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const bankSync = useBankSync();
  const prefetch = () => bankSync && void queryClient.prefetchQuery(prefetchedBanks);
  return (
    <Button
      className={cn(
        'max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:whitespace-normal',
        className,
      )}
      disabled={isStarting}
      onClick={onClick}
      onPointerEnter={prefetch}
      onFocus={prefetch}
      data-testid='connect-bank-button'
    >
      {isStarting ? <Loader className='animate-slow-spin' /> : <Plus />}
      {isStarting ? 'Connecting…' : 'Connect a bank'}
    </Button>
  );
}
