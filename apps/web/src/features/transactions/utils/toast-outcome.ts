import type {BankTransaction} from '@wisp/contracts';
import {toast} from 'sonner';

import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';

export const toastFailure = (transaction: BankTransaction, message: string) =>
  toast.error(message, {description: resolveBankTransactionDisplayTitle(transaction)});

export const toastOutcome = (transaction: BankTransaction, message: string) =>
  toast(message, {description: resolveBankTransactionDisplayTitle(transaction)});
