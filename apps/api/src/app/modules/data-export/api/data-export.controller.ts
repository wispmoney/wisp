import {Body, Controller, Get, HttpCode, Param, Post, Res} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type DataExportCreateRequest,
	type DataExport as DataExportResponse,
	type LatestDataExportResponse,
	passwordReauthRequestSchema,
} from '@wisp/contracts';
import {Response} from 'express';

import {UuidPipe} from '@core/validation/uuid.pipe';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {DataExportService} from '../data-export.service';

@Controller('data-exports')
export class DataExportController {
	constructor(private readonly dataExportService: DataExportService) {}

	@Post()
	@HttpCode(202)
	@Throttle({default: {limit: 3, ttl: minutes(1)}})
	create(
		@Body(new ZodValidationPipe(passwordReauthRequestSchema)) dto: DataExportCreateRequest,
		@CurrentAccount() account: Account,
	): Promise<DataExportResponse> {
		return this.dataExportService.request(account.id, dto.password, dto.twoFactorCode);
	}

	@Get('latest')
	async latest(@CurrentAccount() account: Account): Promise<LatestDataExportResponse> {
		return {export: await this.dataExportService.latest(account.id)};
	}

	@Get(':id/file')
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	async file(
		@CurrentAccount() account: Account,
		@Param('id', new UuidPipe('4')) id: string,
		@Res() response: Response,
	): Promise<void> {
		const {content, createdAt} = await this.dataExportService.file(account.id, id);
		response
			.status(200)
			.type('application/zip')
			.setHeader('Cache-Control', 'no-store')
			.attachment(`wisp-data-${createdAt.toISOString().slice(0, 10)}.zip`)
			.send(content);
	}
}
