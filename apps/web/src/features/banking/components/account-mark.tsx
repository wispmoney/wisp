import {type BankArtwork, BankMark} from './bank-mark';

export function AccountMark({
  account: {bankName, artwork},
}: {
  account: {bankName: string | null; artwork?: BankArtwork};
}) {
  return <BankMark name={bankName} artwork={artwork} />;
}
