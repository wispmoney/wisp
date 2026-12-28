import {useMutation} from '@tanstack/react-query';
import type {ComputerLinkRequest} from '@wisp/contracts';

import {useCurrentAccount} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {api} from '@/utils/api';

import {COMPUTER_LINK} from '../utils/computer-link-copy';

export function useComputerLink(bankId: string) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const failure = useFailureInPlace(COMPUTER_LINK.failed);
  const {mutateAsync, isPending, isSuccess} = useMutation({
    mutationFn: (request: ComputerLinkRequest) =>
      api.post('/accounts/me/computer-link', request, {failsInPlace: true}),
  });
  const send = async () => {
    const report = failure.attempt();
    try {
      await mutateAsync({bankId});
    } catch (error) {
      report(error);
    }
  };
  const sentLine = COMPUTER_LINK.sentTo(currentAccount?.email ?? '');
  return {
    send,
    isPending,
    failed: failure.failed,
    failure: failure.inPlace,
    sentLine,
    sentTo: isSuccess ? sentLine : undefined,
  };
}
