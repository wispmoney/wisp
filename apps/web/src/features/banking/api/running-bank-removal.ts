import {useMutationState} from '@tanstack/react-query';
import type {BankConnectionRemoveRequest} from '@wisp/contracts';

export const DELETE_BANK_CONNECTION_KEY = ['delete-bank-connection'];

export type BankRemoval = {connectionId: string} & BankConnectionRemoveRequest;

export const useBankRemoval = (connectionId: string | undefined, status: 'pending' | 'success') =>
  useMutationState({
    filters: {mutationKey: DELETE_BANK_CONNECTION_KEY, status},
    select: ({state}) => state.variables as BankRemoval | undefined,
  }).find((removal) => removal?.connectionId === connectionId);
