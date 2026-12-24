import {useQuery} from '@tanstack/react-query';
import {type BankConnection, type BankConnectionAspsp, bankNameKey} from '@wisp/contracts';

import {isFileConnection} from '../utils/bank-sync-status';
import {catalogMatch, listedBankNamed} from '../utils/listed-banks';
import {type BankLogos, bankLogoKey, useBankLogos} from './use-bank-logos';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';
import {useGetSupportedBanks} from './use-get-supported-banks';

export type BankArtworkLookup = (
  name: string | null,
  connection?: BankConnection | null,
) => Pick<BankConnectionAspsp, 'logo' | 'logoUrl'> | undefined;

export function useBankArtwork(names: readonly (string | null)[]) {
  const logos: BankLogos = useBankLogos(true);
  const {data: connections = []} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const synced = connections.filter((connection) => !isFileConnection(connection));
  const syncedNamed = (name: string) =>
    synced.find(({aspspName}) => bankNameKey(aspspName) === bankNameKey(name));
  const needsCatalog = names.some((name) => name && !syncedNamed(name) && listedBankNamed(name));
  const {supportedBanks} = useGetSupportedBanks(needsCatalog, {asArtwork: true});

  const artwork: BankArtworkLookup = (name, given) => {
    if (!name) return undefined;
    const connection = given && !isFileConnection(given) ? given : syncedNamed(name);
    if (connection) return logos[bankLogoKey(connection.aspspName, connection.aspspCountry)];
    const listed = listedBankNamed(name);
    const match = listed && supportedBanks ? catalogMatch(listed, supportedBanks) : undefined;
    return match && {logo: match.logo, logoUrl: match.logoUrl};
  };
  return artwork;
}
