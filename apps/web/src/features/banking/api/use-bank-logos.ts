import {queryOptions, skipToken, useQuery, useQueryClient} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {useEffect, useMemo} from 'react';

import {isFileConnection} from '../utils/bank-sync-status';
import {bankQueryKeys} from './query-keys';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';
import {useGetSupportedBanks} from './use-get-supported-banks';

export type BankLogos = Record<string, Pick<BankConnectionAspsp, 'logoUrl' | 'logo'>>;

const connectedBankLogosQueryOptions = queryOptions<BankLogos>({
  queryKey: bankQueryKeys.connectedBankLogos,
  queryFn: skipToken,
});

export function bankLogoKey(name: string, country: string) {
  return `${country.trim().toUpperCase()}:${name.trim().toLowerCase()}`;
}

export const useBankLogos = (enabled: boolean) => {
  const queryClient = useQueryClient();
  const {data: connections, dataUpdatedAt} = useQuery({
    ...bankConnectionsQueryOptions,
    enabled: false,
  });
  const lacksLogo = !!connections?.some(
    (connection) => !connection.logo && !isFileConnection(connection),
  );
  const {supportedBanks} = useGetSupportedBanks(enabled && lacksLogo, {asArtwork: true});
  const {data: savedLogos} = useQuery(connectedBankLogosQueryOptions);

  const logos = useMemo(() => {
    if (!connections) return undefined;
    if (lacksLogo && !supportedBanks) return undefined;
    const connected = new Set(
      connections.map((connection) => bankLogoKey(connection.aspspName, connection.aspspCountry)),
    );
    const logos: BankLogos = {};
    for (const bank of supportedBanks ?? []) {
      const key = bankLogoKey(bank.name, bank.country);
      if ((bank.logo || bank.logoUrl) && connected.has(key))
        logos[key] = {logo: bank.logo, logoUrl: bank.logoUrl};
    }
    for (const connection of connections) {
      if (connection.logo)
        logos[bankLogoKey(connection.aspspName, connection.aspspCountry)] = {logo: connection.logo};
    }
    return logos;
  }, [supportedBanks, connections, lacksLogo]);

  useEffect(() => {
    if (logos) queryClient.setQueryData(connectedBankLogosQueryOptions.queryKey, logos);
  }, [logos, dataUpdatedAt, queryClient]);

  return logos ?? savedLogos ?? {};
};
