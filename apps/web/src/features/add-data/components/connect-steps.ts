import type {BankConnectionAspsp} from '@wisp/contracts';

export type ConnectingBank = Pick<BankConnectionAspsp, 'name' | 'country'>;

export type ReturnedResult = 'no_accounts' | 'cancelled' | 'error';

export type ConnectStep =
  | {kind: 'bank'}
  | {kind: 'country'}
  | {kind: 'confirm'; bank: BankConnectionAspsp}
  | {kind: 'returned'; result: ReturnedResult; bank: ConnectingBank | null};
