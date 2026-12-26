import type {BankArtwork} from './bank-logo';
import {BankMark} from './bank-mark';

export function AccountMark({
  account: {bankName, artwork},
}: {
  account: {bankName: string | null; artwork?: BankArtwork};
}) {
  return <BankMark round name={bankName} artwork={artwork} />;
}
