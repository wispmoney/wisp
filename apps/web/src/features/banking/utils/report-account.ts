import type {BankArtwork} from '../components/bank-mark';

export type ReportAccount = {
  id: string;
  name: string;
  bankName: string | null;
  currency: string;
  artwork?: BankArtwork;
  freshness: string | null | undefined;
};
