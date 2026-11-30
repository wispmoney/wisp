import type {BankConnection} from '@wisp/contracts';
import {toast} from 'sonner';

import {useStartBankConnection} from '@/features/banking/api/use-start-bank-connection';
import type {ConnectingBank as Bank} from '@/features/banking/components/connect-bank-steps';
import {wasToasted} from '@/utils/api';

/** The bank this tab last left for, so its return can offer to try it again. */
const CONNECTING_KEY = 'wisp-connecting-bank';

export function takeConnectingBank(): Bank | null {
  try {
    const saved = sessionStorage.getItem(CONNECTING_KEY);
    sessionStorage.removeItem(CONNECTING_KEY);
    const bank: unknown = saved && JSON.parse(saved);
    return bank &&
      typeof bank === 'object' &&
      'name' in bank &&
      'country' in bank &&
      typeof bank.name === 'string' &&
      typeof bank.country === 'string'
      ? {name: bank.name, country: bank.country}
      : null;
  } catch {
    return null;
  }
}

export const CONNECT_START_FAILED = "Couldn't add the bank connection. Try again in a moment.";
export const CONNECT_START_FAILED_TOAST = {
  title: "Couldn't add the bank connection",
  description: 'Try again in a moment.',
};

/**
 * Hands off to a bank's own site to connect it, or to reconnect a connection whose access has ended or never
 * finished: the bank returns to Accounts with the result. `connect` rejects for its caller to report; `reconnect`
 * starts from a row with no surface of its own, so it toasts.
 */
export function useConnectBank() {
  const {startBankConnection, isPending} = useStartBankConnection();

  const connect = async (bank: Bank) => {
    const {authorizationUrl} = await startBankConnection({
      aspspName: bank.name,
      aspspCountry: bank.country,
    });
    try {
      sessionStorage.setItem(
        CONNECTING_KEY,
        JSON.stringify({name: bank.name, country: bank.country}),
      );
    } catch {
      // Without storage the return still says what happened, only not at which bank.
    }
    window.location.assign(authorizationUrl);
  };

  const reconnect = async (connection: BankConnection) => {
    try {
      await connect({name: connection.aspspName, country: connection.aspspCountry});
    } catch (error) {
      if (wasToasted(error)) return;
      toast.error(CONNECT_START_FAILED_TOAST.title, {
        description: CONNECT_START_FAILED_TOAST.description,
        id: 'bank-connection-start-failed',
      });
    }
  };

  return {connect, reconnect, isStarting: isPending};
}
