import {CsvLayout} from './csv-layout';
import {AT_LAYOUTS} from './layouts/at';
import {BE_LAYOUTS} from './layouts/be';
import {DE_LAYOUTS} from './layouts/de';
import {FR_LAYOUTS} from './layouts/fr';
import {IE_LAYOUTS} from './layouts/ie';
import {IT_LAYOUTS} from './layouts/it';
import {NL_LAYOUTS} from './layouts/nl';
import {PL_LAYOUTS} from './layouts/pl';
import {SE_LAYOUTS} from './layouts/se';
import {WISP_EXPORT_LAYOUT} from './layouts/wisp-export';

export const namesNoAccount = (
	layout: Pick<CsvLayout, 'accountIban' | 'accountIbanMayBeBlank' | 'accountIbanLine'>,
): boolean =>
	(layout.accountIban === undefined || layout.accountIbanMayBeBlank === true) && layout.accountIbanLine === undefined;

export const CSV_LAYOUTS: readonly CsvLayout[] = [
	...NL_LAYOUTS,
	...DE_LAYOUTS,
	...AT_LAYOUTS,
	...IT_LAYOUTS,
	...BE_LAYOUTS,
	...FR_LAYOUTS,
	...PL_LAYOUTS,
	...IE_LAYOUTS,
	...SE_LAYOUTS,
	WISP_EXPORT_LAYOUT,
];

export const NO_ACCOUNT_LAYOUT_BANKS: readonly string[] = [
	...new Set(CSV_LAYOUTS.filter(namesNoAccount).map(({bank}) => bank)),
];
