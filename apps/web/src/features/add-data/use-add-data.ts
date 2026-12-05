import {createContext, useContext} from 'react';

import type {
  ConnectingBank,
  ReturnedResult,
} from '@/features/banking/components/connect-bank-steps';
import type {ImportStep} from '@/features/file-import/components/use-file-import';

export type ConnectResult = 'connected' | ReturnedResult;

/** The click that opens the sheet: focus goes back to its button when the sheet closes. */
export type Opener = {currentTarget: EventTarget | null};

/** What the shell asks of the Add data sheet, which loads only once it is first asked. */
export type AddDataAsk =
  | {kind: 'menu'}
  | {kind: 'import'}
  | {kind: 'connect'}
  | {kind: 'show'; step: ImportStep}
  | {kind: 'drop'; files: File[]}
  | {kind: 'returned'; result: ReturnedResult; bank: ConnectingBank | null};

export type SheetState = {open: boolean; busy: boolean};

export type AddData = {
  openMenu: (opener?: Opener) => void;
  openImport: (opener?: Opener) => void;
  openConnect: (opener?: Opener) => void;
  showImport: (step: ImportStep, opener?: Opener) => void;
  connectReturned: (result: ConnectResult) => void;
  importOn: boolean;
  /** Whether the account may connect banks; without it, every way in leads to the import. */
  bankSync: boolean;
  isStarting: boolean;
  dropEnabled: boolean;
  importDropped: (files: File[]) => void;
  /**
   * The empty Home says it is shown (`true`) and gone (`false`): while it is, Add data opens as the first run, a
   * centred dialog whose import closes on the filled Home.
   */
  setFirstRun: (shown: boolean) => void;
};

export const AddDataContext = createContext<AddData | null>(null);

export function useAddData() {
  const addData = useContext(AddDataContext);
  if (!addData) throw new Error('useAddData needs the AddDataProvider of the signed-in shell');
  return addData;
}
