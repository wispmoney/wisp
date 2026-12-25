import type {BankConnectionAspsp} from '@wisp/contracts';
import {createContext, useContext} from 'react';

import type {ImportStep} from '@/features/file-import/components/use-file-import';

export type ConnectingBank = Pick<BankConnectionAspsp, 'name' | 'country'>;

export type ReturnedResult = 'no_accounts' | 'cancelled' | 'error';

export type ConnectResult = 'connected' | ReturnedResult;

export type Opener = {currentTarget: EventTarget | null};

export type AddDataAsk =
  | {kind: 'menu'}
  | {kind: 'import'}
  | {kind: 'connect'}
  | {kind: 'show'; step: ImportStep}
  | {kind: 'drop'; files: File[]}
  | {kind: 'returned'; result: ConnectResult; connecting: Connecting | null};

export type Origin = {index: number | null; href: string; firstRun: boolean};

export type Connecting = {bank: ConnectingBank; from: Origin | null};

export type StepsState = {open: boolean; busy: boolean};

export type AddData = {
  openMenu: (opener?: Opener) => void;
  openImport: (opener?: Opener) => void;
  openConnect: (opener?: Opener) => void;
  showImport: (step: ImportStep, opener?: Opener) => void;
  connectReturned: (result: ConnectResult) => void;
  importOn: boolean;
  importSettled: boolean;
  awaitsImportAnswer: boolean;
  bankSync: boolean;
  isStarting: boolean;
  dropEnabled: boolean;
  importDropped: (files: File[]) => void;
  setFirstRun: (shown: boolean) => void;
};

export const AddDataContext = createContext<AddData | null>(null);

export function useAddData() {
  const addData = useContext(AddDataContext);
  if (!addData) throw new Error('useAddData needs the AddDataProvider of the signed-in shell');
  return addData;
}
