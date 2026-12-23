import {type DateSystem} from '../values/dates';

export type WorkbookCell = {type: 'string' | 'number'; value: string};

export type WorkbookSheet = {rows: (WorkbookCell | null)[][]; dateSystem: DateSystem};
