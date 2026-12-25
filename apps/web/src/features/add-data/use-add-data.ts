import {createContext, useContext} from 'react';

import type {ImportStep} from '@/features/file-import/components/use-file-import';

import type {ConnectingBank, ReturnedResult} from './components/connect-bank-steps';

export type ConnectResult = 'connected' | ReturnedResult;

export type Opener = {currentTarget: EventTarget | null};

export type AddDataAsk =
  | {kind: 'menu'}
  | {kind: 'import'; fromAddress?: boolean}
  | {kind: 'connect'}
  | {kind: 'show'; step: ImportStep}
  | {kind: 'drop'; files: File[]}
  | {kind: 'returned'; result: ReturnedResult; bank: ConnectingBank | null};

export type SheetState = {open: boolean; busy: boolean};

export type AddData = {
  openMenu: (opener?: Opener) => void;
  openImport: (opener?: Opener) => void;
  openImportFromAddress: () => void;
  openConnect: (opener?: Opener) => void;
  showImport: (step: ImportStep, opener?: Opener) => void;
  connectReturned: (result: ConnectResult) => void;
  importOn: boolean;
  importSettled: boolean;
  awaitsImportAnswer: boolean;
  bankSync: boolean;
  isStarting: boolean;
  sheetOpen: boolean;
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
