import {ArgumentMetadata, ParseUUIDPipe} from '@nestjs/common';

import {invalidRequest} from '@core/errors/wisp.error';

export class UuidPipe extends ParseUUIDPipe {
	constructor(private readonly uuidVersion?: '4') {
		super({version: uuidVersion});
	}

	override transform(value: string, {data}: ArgumentMetadata): Promise<string> {
		if (this.isUUID(value, this.uuidVersion)) return Promise.resolve(value);
		throw invalidRequest([{field: String(data), rule: `${data} must be a UUID`}]);
	}
}
