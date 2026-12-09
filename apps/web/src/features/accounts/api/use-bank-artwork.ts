import {useQuery} from '@tanstack/react-query';
import {type BankConnection, type BankConnectionAspsp, bankNameKey} from '@wisp/contracts';

import {type BankLogos, bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {catalogMatch, listedBankNamed} from '@/features/file-import/utils/picked-bank';

export type BankArtworkLookup = (
  name: string | null,
  connection?: BankConnection | null,
) => Pick<BankConnectionAspsp, 'logo' | 'logoUrl'> | undefined;

/**
 * The logo for a bank the owner has, by name, as `BankLogo` takes it: its synced connection's (the one given, else
 * one of that name), else for a bank only imported the connectable bank of a listed bank's name. Undefined leaves `BankLogo` its initials. `names` are the
 * banks shown, so the provider's bank list is read only when one of them needs it.
 */
export function useBankArtwork(names: readonly (string | null)[]) {
  const logos: BankLogos = useBankLogos(true);
  const {data: connections = []} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const synced = connections.filter((connection) => !isFileConnection(connection));
  const syncedNamed = (name: string) =>
    synced.find(({aspspName}) => bankNameKey(aspspName) === bankNameKey(name));
  const needsCatalog = names.some((name) => name && !syncedNamed(name) && listedBankNamed(name));
  const {supportedBanks} = useGetSupportedBanks(needsCatalog);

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
