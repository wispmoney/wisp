import {HttpException, HttpStatus} from '@nestjs/common';
import type {BankImportAccountQuestion, BankImportError, BankImportErrorCode} from '@wisp/contracts';
import {BANK_IMPORT_MAX_IMPORTED_ACCOUNTS, BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY} from '@wisp/contracts';

import {
	MAX_ARCHIVE_ENTRIES,
	MAX_ARCHIVE_UNPACKED_BYTES,
	MAX_DROP_BYTES,
	MAX_FILES_PER_DROP,
	MAX_FILE_BYTES,
	MAX_ROWS_PER_DROP,
} from './parsers/parse-limits';

const megabytes = (bytes: number) => `${bytes / (1024 * 1024)} MB`;

const REFUSALS: Record<BankImportErrorCode, {status: HttpStatus; message: string}> = {
	unsupported_format: {
		status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
		message:
			'This file type is not supported yet. Export a CAMT.053, MT940 or OFX statement, or one of the bank exports Wisp reads.',
	},
	layout_not_recognized: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: "This file looks like a bank's CSV export, but its rows don't match that export's layout.",
	},
	layout_unknown: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: 'This file holds a table, but not in a layout Wisp knows.',
	},
	layout_not_mappable: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: "Wisp couldn't work out this file's columns. Nothing was imported.",
	},
	several_accounts: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message:
			'This file holds the transactions of several accounts. Export one account at a time. Nothing was imported.',
	},
	mapper_unavailable: {
		status: HttpStatus.SERVICE_UNAVAILABLE,
		message: "Wisp can't work out file columns right now. This file isn't supported yet.",
	},
	// apps/api/docs/file-import.md, "Refusals": `mapper_limit_reached` answers 422, since the web reads every 429 as
	// the general rate limit.
	mapper_limit_reached: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: `Wisp has worked out the columns of ${BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY} files in the last 24 hours. Try again later.`,
	},
	layout_proposal_expired: {
		status: HttpStatus.GONE,
		message: 'This preview has expired. Work out the columns again.',
	},
	layout_limit_reached: {
		status: HttpStatus.CONFLICT,
		message: 'You have 50 saved layouts. Remove one first.',
	},
	account_limit_reached: {
		status: HttpStatus.CONFLICT,
		message: `Couldn't add more than ${BANK_IMPORT_MAX_IMPORTED_ACCOUNTS} imported accounts, the most Wisp keeps. Remove accounts you no longer need first. Nothing was imported.`,
	},
	legacy_xls_not_supported: {
		status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
		message:
			"Wisp can't read old Office files such as .xls and .doc. Download the statement again as CAMT.053, MT940, CSV or an Excel .xlsx file.",
	},
	pdf_not_supported: {
		status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
		message:
			"Wisp can't read PDF files yet. Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file.",
	},
	file_too_large: {
		status: HttpStatus.PAYLOAD_TOO_LARGE,
		message: `A file can be at most ${megabytes(MAX_FILE_BYTES)}.`,
	},
	drop_too_large: {
		status: HttpStatus.PAYLOAD_TOO_LARGE,
		message: `These files are too large together. One drop can hold at most ${megabytes(MAX_DROP_BYTES)}.`,
	},
	archive_too_large: {
		status: HttpStatus.PAYLOAD_TOO_LARGE,
		message: `An archive can unpack to at most ${megabytes(MAX_ARCHIVE_UNPACKED_BYTES)}.`,
	},
	too_many_files: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: `Drop at most ${MAX_FILES_PER_DROP} files at once, with at most ${MAX_ARCHIVE_ENTRIES} statements in an archive.`,
	},
	too_many_rows: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: `One drop can hold at most ${MAX_ROWS_PER_DROP.toLocaleString('en-US')} transactions.`,
	},
	parse_failed: {status: HttpStatus.UNPROCESSABLE_ENTITY, message: "Wisp couldn't read this file."},
	parse_timeout: {status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Reading this file took too long.'},
	ambiguous_target_account: {
		status: HttpStatus.CONFLICT,
		message: 'More than one of your accounts fits this statement. Choose the account to import into.',
	},
	target_account_unconfirmed: {
		status: HttpStatus.CONFLICT,
		message:
			'Wisp found few of these transactions in the account this statement would go to. Choose the account to import into.',
	},
	target_account_mismatch: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: 'This file does not belong to the chosen account. Drop the statements of one account in its currency.',
	},
	account_bank_conflict: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message: "This account number is already used by another bank's statements. Nothing was imported.",
	},
	account_busy: {
		status: HttpStatus.CONFLICT,
		message: 'This account is syncing with your bank. Try again in a moment.',
	},
	multiple_bank_connections: {
		status: HttpStatus.UNPROCESSABLE_ENTITY,
		message:
			'This drop holds statements of accounts from more than one bank connection. Import each bank separately.',
	},
	import_busy: {
		status: HttpStatus.SERVICE_UNAVAILABLE,
		message: 'Wisp is busy right now. Try again in a moment.',
	},
};

export class BankImportRefusalException extends HttpException {
	constructor(
		readonly code: BankImportErrorCode,
		file: number | null = null,
		accountQuestions?: BankImportAccountQuestion[],
		layout?: string,
		retryAt?: string,
	) {
		const {status, message} = REFUSALS[code];
		const body: BankImportError = {statusCode: status, message, code, file};
		if (accountQuestions) body.accountQuestions = accountQuestions;
		if (layout) body.layout = layout;
		if (retryAt) body.retryAt = retryAt;
		super(body, status);
	}
}
