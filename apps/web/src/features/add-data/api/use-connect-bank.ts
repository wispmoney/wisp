import {useRouter} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {useStartBankConnection} from '@/features/banking/api/use-start-bank-connection';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {type ConnectingBank, type Origin, keepConnectingBank} from '@/utils/connecting-bank';

export const CONNECT_START_FAILED = "Couldn't add the bank connection. Try again in a moment.";
export const CONNECT_START_FAILED_TOAST = {
  title: "Couldn't add the bank connection",
  description: 'Try again in a moment.',
};
export const RECONNECT_START_FAILED = "Couldn't reconnect the bank. Try again in a moment.";
export const RECONNECT_START_FAILED_TOAST = {
  title: "Couldn't reconnect the bank",
  description: 'Try again in a moment.',
};

export function useConnectBank() {
  const router = useRouter();
  const accountId = useCurrentAccountId();
  const {startBankConnection, isPending} = useStartBankConnection();

  const connect = async (bank: ConnectingBank, from: Origin | null = null) => {
    const {authorizationUrl} = await startBankConnection({
      aspspName: bank.name,
      aspspCountry: bank.country,
    });
    if (accountId) keepConnectingBank(accountId, {bank, from});
    window.location.assign(authorizationUrl);
  };

  const reconnect = async (connection: BankConnection, report?: (error: unknown) => void) => {
    try {
      await connect(
        {name: connection.aspspName, country: connection.aspspCountry},
        {index: null, href: router.state.location.href, firstRun: false},
      );
    } catch (error) {
      if (report) return report(error);
      if (wasToasted(error) || reportedAsOfflineOrRateLimit(error)) return;
      const {title, description} = RECONNECT_START_FAILED_TOAST;
      notice.failure(title, {
        description,
        id: 'bank-reconnection-start-failed',
      });
    }
  };

  return {connect, reconnect, isStarting: isPending};
}
