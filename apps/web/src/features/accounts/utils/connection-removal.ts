import type {BankConnection} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';

const DESTRUCTIVE_CONNECTION_STATUSES = ['AUTHORIZED', 'EXPIRED'] as const;

export const isDestructive = ({status}: BankConnection) =>
  (DESTRUCTIVE_CONNECTION_STATUSES as readonly string[]).includes(status);

export const offersKeeping = (connection: BankConnection) =>
  isDestructive(connection) && connection.bankAccounts.length > 0 && !isFileConnection(connection);

export const removalVerb = (connection: BankConnection) =>
  offersKeeping(connection) || connection.bankAccounts.length === 0 ? 'Remove' : 'Delete';
