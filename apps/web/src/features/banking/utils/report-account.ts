import type {BankArtwork} from '../components/bank-logo';

export type ReportAccount = {
  id: string;
  name: string;
  bankName: string | null;
  artwork?: BankArtwork;
  freshness: string;
};
