import {Controller, Get, NotFoundException, Param, ParseUUIDPipe, Res, StreamableFile} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {Response} from 'express';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {MERCHANT_LOGO_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {MERCHANT_LOGO_MASK_VERSIONS, MerchantLogoMaskVersion} from './merchant-logo-mask';
import {MerchantLogoMaskService} from './merchant-logo-mask.service';
import {MerchantLogoService} from './merchant-logo.service';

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
		@Param('logoId', ParseUUIDPipe) logoId: string,
		@Param('version') version: string,
		@Param('algorithm') algorithm: string,
		@Res({passthrough: true}) response: Response,
	): Promise<StreamableFile> {
		if (!MERCHANT_LOGO_MASK_VERSIONS.some((known) => known === algorithm))
			throw new NotFoundException(MERCHANT_LOGO_NOT_FOUND);
		const original = await this.merchantLogoService.getLogoImage(account.id, logoId, version);
		const image = await this.masks.getImage(original, algorithm as MerchantLogoMaskVersion);
		return this.png(response, image);
	}

	@Get(':logoId/:version')
	@Throttle({default: {limit: 1200, ttl: minutes(1)}})
	async getLogo(
		@CurrentAccount() account: Account,
		@Param('logoId', ParseUUIDPipe) logoId: string,
		@Param('version') version: string,
		@Res({passthrough: true}) response: Response,
	): Promise<StreamableFile> {
		const image = await this.merchantLogoService.getLogoImage(account.id, logoId, version);
		return this.png(response, image);
	}

	private png(response: Response, image: Buffer): StreamableFile {
		response.set({
			'Cache-Control': 'private, max-age=31536000, immutable',
			'Cross-Origin-Resource-Policy': 'same-site',
		});
		return new StreamableFile(image, {type: 'image/png', length: image.length});
	}
}
