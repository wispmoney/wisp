import type {BankConnection} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {useStartBankConnection} from '@/features/banking/api/use-start-bank-connection';
import {reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {readStorage, writeStorage} from '@/utils/storage';

import type {ConnectingBank as Bank} from '../components/connect-steps';

const CONNECTING_KEY = 'wisp-connecting-bank';

export function takeConnectingBank(): Bank | null {
  const saved = readStorage('session', CONNECTING_KEY);
  if (!writeStorage('session', CONNECTING_KEY, null)) return null;
  try {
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

export function useConnectBank() {
  const {startBankConnection, isPending} = useStartBankConnection();

  const connect = async (bank: Bank) => {
    const {authorizationUrl} = await startBankConnection({
      aspspName: bank.name,
      aspspCountry: bank.country,
    });
    writeStorage(
      'session',
      CONNECTING_KEY,
      JSON.stringify({name: bank.name, country: bank.country}),
    );
    window.location.assign(authorizationUrl);
  };

  const reconnect = async (connection: BankConnection) => {
    try {
      await connect({name: connection.aspspName, country: connection.aspspCountry});
    } catch (error) {
      if (wasToasted(error) || reportedAsOfflineOrRateLimit(error)) return;
      notice.failure(CONNECT_START_FAILED_TOAST.title, {
        description: CONNECT_START_FAILED_TOAST.description,
        id: 'bank-connection-start-failed',
      });
    }
  };

  return {connect, reconnect, isStarting: isPending};
}
