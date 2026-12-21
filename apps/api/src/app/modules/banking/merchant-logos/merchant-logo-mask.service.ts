import {Inject, Injectable} from '@nestjs/common';
import Redis from 'ioredis';
import {createHash} from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

import {merchantError} from '../errors/banking-errors';
import {LogoCache} from '../logo-cache';
import {MERCHANT_LOGO_MASK_VERSION, MerchantLogoMaskVersion, createMerchantLogoMask} from './merchant-logo-mask';

@Injectable()
export class MerchantLogoMaskService {
	private readonly cache: LogoCache;
	constructor(@Inject(REDIS) redis: Redis) {
		this.cache = new LogoCache(redis);
	}

	getImage(original: Buffer, version: MerchantLogoMaskVersion = MERCHANT_LOGO_MASK_VERSION): Promise<Buffer> {
		return this.cache.getOrCreate(
			`merchant-logo:${version}:`,
			createHash('sha256').update(original).digest('hex'),
			async () => {
				const image = await createMerchantLogoMask(original, version);
				if (!image) throw merchantError(404, 'merchant_logo_not_found');
				return image;
			},
		);
	}
}
