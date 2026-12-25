import {useRouter} from '@tanstack/react-router';
import type {BankConnection} from '@wisp/contracts';
import {z} from 'zod';

import {notice} from '@/components/core/notice';
import {useStartBankConnection} from '@/features/banking/api/use-start-bank-connection';
import {reportedAsOfflineOrRateLimit, wasToasted} from '@/utils/api';
import {readStorage, writeStorage} from '@/utils/storage';

import type {Connecting, ConnectingBank, Origin} from '../use-add-data';

const CONNECTING_KEY = 'wisp-connecting-bank';

const connectingSchema = z.object({
  name: z.string(),
  country: z.string(),
  from: z
    .object({href: z.string().startsWith('/'), firstRun: z.boolean()})
    .nullish()
    .catch(null),
});

export function connectingBank(): Connecting | null {
  const saved = readStorage('session', CONNECTING_KEY);
  if (!saved) return null;
  try {
    const {name, country, from} = connectingSchema.parse(JSON.parse(saved));
    return {bank: {name, country}, from: from ? {...from, index: null} : null};
  } catch {
    return null;
  }
}

export function takeConnectingBank(): Connecting | null {
  const connecting = connectingBank();
  return writeStorage('session', CONNECTING_KEY, null) ? connecting : null;
}

export const CONNECT_START_FAILED = "Couldn't add the bank connection. Try again in a moment.";
export const CONNECT_START_FAILED_TOAST = {
  title: "Couldn't add the bank connection",
  description: 'Try again in a moment.',
};

export function useConnectBank() {
  const router = useRouter();
  const {startBankConnection, isPending} = useStartBankConnection();

  const connect = async (bank: ConnectingBank, from: Origin | null = null) => {
    const {authorizationUrl} = await startBankConnection({
      aspspName: bank.name,
      aspspCountry: bank.country,
    });
    writeStorage(
      'session',
      CONNECTING_KEY,
      JSON.stringify({
        name: bank.name,
        country: bank.country,
        from: from && {href: from.href, firstRun: from.firstRun},
      }),
    );
    window.location.assign(authorizationUrl);
  };

  const reconnect = async (connection: BankConnection) => {
    try {
      await connect(
        {name: connection.aspspName, country: connection.aspspCountry},
        {index: null, href: router.state.location.href, firstRun: false},
      );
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
