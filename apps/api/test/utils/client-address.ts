import type {NestExpressApplication} from '@nestjs/platform-express';
import type {Test} from 'supertest';

import {getApp} from '../setup/e2e.setup';

export function readForwardedAddressesE2e(): void {
	(getApp() as unknown as NestExpressApplication).set('trust proxy', 1);
}

export function sentFrom<T extends Test>(test: T, address: string): T {
	return test.set('X-Forwarded-For', address);
}
