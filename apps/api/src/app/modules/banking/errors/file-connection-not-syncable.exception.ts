import {HttpStatus} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class FileConnectionNotSyncableException extends WispError {
	constructor() {
		super(
			HttpStatus.CONFLICT,
			'file_connection_not_syncable',
			BANK_CONNECTION_ERROR_MESSAGES.file_connection_not_syncable,
		);
	}
}
