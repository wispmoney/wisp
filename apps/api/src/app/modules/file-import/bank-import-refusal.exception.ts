import {HttpStatus} from '@nestjs/common';
import type {BankImportAccountQuestion, BankImportError, BankImportErrorCode, ErrorResponse} from '@wisp/contracts';
import {bankImportRefusalMessage} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

const STATUSES: Record<BankImportErrorCode, HttpStatus> = {
	unsupported_format: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
	layout_not_recognized: HttpStatus.UNPROCESSABLE_ENTITY,
	layout_unknown: HttpStatus.UNPROCESSABLE_ENTITY,
	layout_not_mappable: HttpStatus.UNPROCESSABLE_ENTITY,
	several_accounts: HttpStatus.UNPROCESSABLE_ENTITY,
	mapper_unavailable: HttpStatus.SERVICE_UNAVAILABLE,
	// apps/api/docs/file-import.md, "Refusals": `mapper_limit_reached` answers 422, since the web reads every 429 as
	// the general rate limit.
	mapper_limit_reached: HttpStatus.UNPROCESSABLE_ENTITY,
	layout_proposal_expired: HttpStatus.GONE,
	layout_limit_reached: HttpStatus.CONFLICT,
	account_limit_reached: HttpStatus.CONFLICT,
	legacy_xls_not_supported: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
	pdf_not_supported: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
	file_too_large: HttpStatus.PAYLOAD_TOO_LARGE,
	drop_too_large: HttpStatus.PAYLOAD_TOO_LARGE,
	archive_too_large: HttpStatus.PAYLOAD_TOO_LARGE,
	too_many_files: HttpStatus.UNPROCESSABLE_ENTITY,
	too_many_rows: HttpStatus.UNPROCESSABLE_ENTITY,
	parse_failed: HttpStatus.UNPROCESSABLE_ENTITY,
	parse_timeout: HttpStatus.UNPROCESSABLE_ENTITY,
	ambiguous_target_account: HttpStatus.CONFLICT,
	target_account_unconfirmed: HttpStatus.CONFLICT,
	target_account_mismatch: HttpStatus.UNPROCESSABLE_ENTITY,
	account_bank_conflict: HttpStatus.UNPROCESSABLE_ENTITY,
	account_busy: HttpStatus.CONFLICT,
	multiple_bank_connections: HttpStatus.UNPROCESSABLE_ENTITY,
	import_busy: HttpStatus.SERVICE_UNAVAILABLE,
};

export class BankImportRefusalException extends WispError {
	declare readonly code: BankImportErrorCode;

	constructor(
		code: BankImportErrorCode,
		file: number | null = null,
		accountQuestions?: BankImportAccountQuestion[],
		layout?: string,
		retryAt?: string,
	) {
		const details: Omit<BankImportError, keyof ErrorResponse<BankImportErrorCode>> = {file};
		if (accountQuestions) details.accountQuestions = accountQuestions;
		if (layout) details.layout = layout;
		if (retryAt) details.retryAt = retryAt;
		super(STATUSES[code], code, bankImportRefusalMessage({code, file}), details);
	}
}
