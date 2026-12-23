import {bankNameKey, bankNameSpelling} from '@wisp/contracts';

import {STATEMENT_BANKS} from '../parsers/parse-result';
import {CsvLayout} from '../parsers/tables/csv-layout';
import {NO_ACCOUNT_LAYOUT_BANKS, namesNoAccount} from '../parsers/tables/csv-layouts';

const MAX_BANK_NAME_LENGTH = 60;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;

export function layoutBankName(name: string): string | null {
	const written = name.replace(CONTROL_CHARACTERS, ' ').trim();
	return written && written.length <= MAX_BANK_NAME_LENGTH ? bankNameSpelling(written) : null;
}

export function reservedBank(name: string): string | undefined {
	return STATEMENT_BANKS.find((bank) => reservationKey(bank) === reservationKey(name));
}

function reservationKey(name: string): string {
	return bankNameKey(name.normalize('NFKC'));
}

export function reservedLayoutBank(bankName: string, layout: CsvLayout): string | undefined {
	return (
		reservedBank(bankName) ??
		(namesNoAccount(layout)
			? NO_ACCOUNT_LAYOUT_BANKS.find((bank) => reservationKey(bank) === reservationKey(bankName))
			: undefined)
	);
}

export function bankNameOf(value: string | null): string | null {
	const name = value?.replace(CONTROL_CHARACTERS, ' ').trim().slice(0, MAX_BANK_NAME_LENGTH).trim();
	return name || null;
}
