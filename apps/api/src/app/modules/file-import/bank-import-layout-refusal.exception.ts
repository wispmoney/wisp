import {type BankImportLayoutErrorCode, bankImportLayoutErrorMessage} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class BankImportLayoutRefusalException extends WispError {
	declare readonly code: BankImportLayoutErrorCode;

	constructor(status: number, code: BankImportLayoutErrorCode, details: {column?: number; bank?: string} = {}) {
		super(status, code, bankImportLayoutErrorMessage({code, ...details}), details);
	}
}
