import {Controller, Get, Param, Res, StreamableFile} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {Response} from 'express';

import {UuidPipe} from '@core/validation/uuid.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {immutablePng} from '../bank-logos/logo-cache';
import {MerchantLogoService} from './merchant-logo.service';

const LOGO_ID = new UuidPipe();

@Controller('merchant-logos')
export class MerchantLogoController {
	constructor(private readonly merchantLogoService: MerchantLogoService) {}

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
