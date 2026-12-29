import {CallHandler, ExecutionContext, Injectable, NestInterceptor, PayloadTooLargeException} from '@nestjs/common';
import {FilesInterceptor} from '@nestjs/platform-express';
import type {MulterOptions} from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import {Request, Response} from 'express';
import {Writable} from 'node:stream';
import {Observable, finalize} from 'rxjs';

import {invalidRequest} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';

import {BankImportRefusalError} from '../bank-import-refusal.error';
import {importRequestError} from '../bank-import-request.error';
import {MAX_DROP_BYTES, MAX_FILES_PER_DROP, MAX_FILE_BYTES, MULTIPART_ALLOWANCE_BYTES} from '../parsers/parse-limits';
import {BANK_IMPORT_MAPPING_FIELD} from '../saved-layouts/layout-correction';
import {BankImportUploadQueue, ReleaseUploadSlot, UploadWaitEnded} from './bank-import-upload-queue';

const BANK_IMPORT_FILES_FIELD = 'files';
const UNEXPECTED_FIELD = 'Unexpected field.';
export const BANK_IMPORT_ACCOUNT_FIELD = 'bankAccountId';
export const BANK_IMPORT_ACCOUNT_CHOICES_FIELD = 'accountChoices';
export const BANK_IMPORT_BANK_FIELD = 'bankId';
export const BANK_IMPORT_ID_FIELD = 'importId';

const TEXT_FIELDS: readonly string[] = [
	BANK_IMPORT_ACCOUNT_FIELD,
	BANK_IMPORT_ACCOUNT_CHOICES_FIELD,
	BANK_IMPORT_BANK_FIELD,
	BANK_IMPORT_ID_FIELD,
];
const MAX_TEXT_FIELD_BYTES = 16 * 1024;
const MAX_UPLOAD_BYTES = MAX_DROP_BYTES + MULTIPART_ALLOWANCE_BYTES;
const BUSY_RETRY_AFTER_SECONDS = 10;
const FILES_SEEN = Symbol('bankImportFilesSeen');
const RELEASE_SLOT = Symbol('bankImportReleaseSlot');

type UploadRequest = Request & {[FILES_SEEN]?: number; [RELEASE_SLOT]?: ReleaseUploadSlot};

/** Multer: once busboy stops, multer drops the files read so far and discards the rest of the body. */
function countingStreamHandler(request: UploadRequest, busboy: Writable) {
	let received = 0;
	const count = (chunk: Buffer) => {
		received += chunk.length;
		if (received <= MAX_UPLOAD_BYTES) return;
		stop();
		request[RELEASE_SLOT]?.();
		busboy.destroy(new BankImportRefusalError('drop_too_large'));
	};
	const stop = () => request.off('data', count);
	// Node.js: a data listener added in the same tick as the pipe sees every chunk; the pipe still pauses the body for
	// busboy.
	request.pipe(busboy);
	request.on('data', count);
	request.once('end', stop);
	request.once('close', stop);
}

// Multer: without a storage or destination, it keeps each file in memory as a buffer.
const Upload = FilesInterceptor(BANK_IMPORT_FILES_FIELD, MAX_FILES_PER_DROP + 1, {
	limits: {
		fileSize: MAX_FILE_BYTES,
		files: MAX_FILES_PER_DROP + 1,
		fields: TEXT_FIELDS.length,
		fieldSize: MAX_TEXT_FIELD_BYTES,
	},
	fileFilter: (request, file, accept) => {
		const counted = request as UploadRequest;
		const seen = (counted[FILES_SEEN] ?? 0) + 1;
		counted[FILES_SEEN] = seen;
		if (file.fieldname !== BANK_IMPORT_FILES_FIELD)
			return accept(invalidRequest([{field: file.fieldname, rule: UNEXPECTED_FIELD}]), false);
		if (seen > MAX_FILES_PER_DROP) return accept(new BankImportRefusalError('too_many_files'), false);
		accept(null, true);
	},
	// Multer: `streamHandler` is its own option, which NestJS's options type does not list.
	streamHandler: countingStreamHandler,
} as MulterOptions);

function discardBody(request: Request): Promise<void> {
	return new Promise((resolve) => {
		if (request.readableEnded || request.destroyed) return resolve();
		request.once('end', () => resolve());
		request.once('close', () => resolve());
		request.once('error', () => resolve());
		request.resume();
	});
}

@Injectable()
export class BankImportUploadInterceptor implements NestInterceptor {
	protected readonly textFields: readonly string[] = TEXT_FIELDS;
	private readonly upload = new Upload();

	constructor(private readonly queue: BankImportUploadQueue) {}

	async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
		const http = context.switchToHttp();
		const request = http.getRequest<UploadRequest>();
		const response = http.getResponse<Response>();

		if (Number(request.headers['content-length']) > MAX_UPLOAD_BYTES) {
			await discardBody(request);
			throw new BankImportRefusalError('drop_too_large');
		}

		const release = await this.waitForSlot(request, response);
		request[RELEASE_SLOT] = release;
		let handedOver = false;
		try {
			const checkedNext: CallHandler = {
				handle: () => {
					const body = request.body as Record<string, unknown> | undefined;
					const extraField = Object.keys(body ?? {}).find((field) => !this.textFields.includes(field));
					if (extraField !== undefined) throw invalidRequest([{field: extraField, rule: UNEXPECTED_FIELD}]);
					return next.handle();
				},
			};
			const handled = await this.upload.intercept(context, checkedNext);
			handedOver = true;
			return handled.pipe(finalize(release));
		} catch (error) {
			if (error instanceof PayloadTooLargeException) {
				throw new BankImportRefusalError('file_too_large', request[FILES_SEEN] ?? null);
			}
			throw error;
		} finally {
			if (!handedOver) release();
		}
	}

	private async waitForSlot(request: Request, response: Response): Promise<ReleaseUploadSlot> {
		const left = new AbortController();
		const onClose = () => left.abort();
		response.once('close', onClose);
		try {
			if (request.destroyed || response.destroyed) left.abort();
			return await this.queue.acquire((request.user as Account).id, left.signal);
		} catch (error) {
			if (error instanceof UploadWaitEnded && error.reason === 'timeout') {
				response.setHeader('Retry-After', String(BUSY_RETRY_AFTER_SECONDS));
				throw new BankImportRefusalError('import_busy');
			}
			if (error instanceof UploadWaitEnded) throw importRequestError(400, 'upload_closed');
			throw error;
		} finally {
			response.off('close', onClose);
		}
	}
}

@Injectable()
export class LayoutCorrectionUploadInterceptor extends BankImportUploadInterceptor {
	protected override readonly textFields: readonly string[] = [BANK_IMPORT_MAPPING_FIELD];
}
