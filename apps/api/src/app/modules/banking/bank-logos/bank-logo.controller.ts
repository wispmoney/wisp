import {Controller, Get, Param, Res, StreamableFile} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {BankLogo} from '@wisp/contracts';
import {Response} from 'express';

import {immutablePng} from '../logo-cache';
import {bankLogoName} from './bank-logo-reference';
import {BankLogoService} from './bank-logo.service';

@Controller('bank-connections/aspsps/logos')
export class BankLogoController {
	constructor(private readonly logos: BankLogoService) {}

	@Get(':country/:name')
	@Throttle({default: {limit: 1200, ttl: minutes(1)}})
	async metadata(
		@Param('country') country: string,
		@Param('name') name: string,
		@Res({passthrough: true}) response: Response,
	): Promise<BankLogo> {
		const logo = await this.logos.getMetadata(country, bankLogoName(name));
		response.set('Cache-Control', 'private, max-age=86400');
		return logo;
	}

	@Get(':country/:name/:algorithm/:hash')
	@Throttle({default: {limit: 1200, ttl: minutes(1)}})
	async image(
		@Param('country') country: string,
		@Param('name') name: string,
		@Param('algorithm') algorithm: string,
		@Param('hash') hash: string,
		@Res({passthrough: true}) response: Response,
	): Promise<StreamableFile> {
		return immutablePng(response, await this.logos.getImage(country, bankLogoName(name), algorithm, hash));
	}
}
