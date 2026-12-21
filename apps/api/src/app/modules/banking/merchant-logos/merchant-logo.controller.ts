import {Controller, Get, NotFoundException, Param, Res, StreamableFile} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {Response} from 'express';

import {UuidPipe} from '@core/validation/uuid.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {MERCHANT_LOGO_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {immutablePng} from '../logo-cache';
import {MERCHANT_LOGO_MASK_VERSIONS, MerchantLogoMaskVersion} from './merchant-logo-mask';
import {MerchantLogoMaskService} from './merchant-logo-mask.service';
import {MerchantLogoService} from './merchant-logo.service';

const LOGO_ID = new UuidPipe();

@Controller('merchant-logos')
export class MerchantLogoController {
	constructor(
		private readonly merchantLogoService: MerchantLogoService,
		private readonly masks: MerchantLogoMaskService,
	) {}

	// apps/api/docs/merchant-logos.md, "Serving": the logo's owner is checked before any mask lookup.
	@Get(':logoId/:version/:algorithm')
	@Throttle({default: {limit: 1200, ttl: minutes(1)}})
	async getMask(
		@CurrentAccount() account: Account,
		@Param('logoId', LOGO_ID) logoId: string,
		@Param('version') version: string,
		@Param('algorithm') algorithm: string,
		@Res({passthrough: true}) response: Response,
	): Promise<StreamableFile> {
		if (!MERCHANT_LOGO_MASK_VERSIONS.some((known) => known === algorithm))
			throw new NotFoundException(MERCHANT_LOGO_NOT_FOUND);
		const original = await this.merchantLogoService.getLogoImage(account.id, logoId, version);
		return immutablePng(response, await this.masks.getImage(original, algorithm as MerchantLogoMaskVersion));
	}

	@Get(':logoId/:version')
	@Throttle({default: {limit: 1200, ttl: minutes(1)}})
	async getLogo(
		@CurrentAccount() account: Account,
		@Param('logoId', LOGO_ID) logoId: string,
		@Param('version') version: string,
		@Res({passthrough: true}) response: Response,
	): Promise<StreamableFile> {
		return immutablePng(response, await this.merchantLogoService.getLogoImage(account.id, logoId, version));
	}
}
