import {createContext, useContext} from 'react';

import type {ImportStep} from '@/features/file-import/components/use-file-import';
import type {Opener} from '@/hooks/use-return-focus';
import type {Connecting} from '@/utils/connecting-bank';

export type ReturnedResult = 'no_accounts' | 'cancelled' | 'error';

export type ConnectResult = 'connected' | ReturnedResult;

export type AddDataAsk =
  | {kind: 'menu'}
  | {kind: 'history'}
  | {kind: 'import'; bankId?: string}
  | {kind: 'connect'}
  | {kind: 'show'; step: ImportStep}
  | {kind: 'drop'; files: File[]}
  | {kind: 'returned'; result: ConnectResult; connecting: Connecting | null; entry: string};

export type StepsState = {open: boolean; busy: boolean};

export type AddData = {
  openMenu: (opener?: Opener) => void;
  openHistory: (opener?: Opener) => void;
  openImport: (opener?: Opener) => void;
  openBankFile: (bankId: string, opener?: Opener) => void;
  openConnect: (opener?: Opener) => void;
  showImport: (step: ImportStep, opener?: Opener) => void;
  connectReturned: (result: ConnectResult, entry: string) => void;
  importOn: boolean;
  areImportsHidden: boolean;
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
