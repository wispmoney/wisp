import {useMutation} from '@tanstack/react-query';
import type {ComputerLinkRequest} from '@wisp/contracts';

import {useCurrentAccount} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useSendAgain} from '@/hooks/use-send-again';
import {api} from '@/utils/api';

import {COMPUTER_LINK} from '../utils/computer-link-copy';
import type {PickedBankId} from '../utils/picked-bank';

export type ComputerLink = ReturnType<typeof useComputerLink>;

export function useComputerLink(bankId: PickedBankId) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const failure = useFailureInPlace(COMPUTER_LINK.failed);
  const again = useSendAgain();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (request: ComputerLinkRequest) =>
      api.post('/accounts/me/computer-link', request, {failsInPlace: true}),
  });
  const send = async () => {
    if (!bankId) return;
    const report = failure.attempt();
    try {
      await mutateAsync({bankId});
      again.noteSent();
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
    clearFailure: failure.giveWay,
    again,
    sentLine,
    sentTo: again.isSent ? sentLine : undefined,
  };
}
