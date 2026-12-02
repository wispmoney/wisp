import {Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {
	DataExportCreateRequest,
	DataExport as DataExportResponse,
	LatestDataExportResponse,
} from '@wisp/contracts';
import {IsNotEmpty, IsString, Length} from 'class-validator';
import {Response} from 'express';

import {Account} from '@modules/account/account.entity';
import {ReauthDto} from '@modules/auth/api/dtos/two-step.dto';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {DataExportService} from '../data-export.service';

export class DataExportCreateDto extends ReauthDto implements DataExportCreateRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}

@Controller('data-exports')
export class DataExportController {
	constructor(private readonly dataExportService: DataExportService) {}

	@Post()
	@HttpCode(202)
	@Throttle({default: {limit: 3, ttl: minutes(1)}})
	create(@Body() dto: DataExportCreateDto, @CurrentAccount() account: Account): Promise<DataExportResponse> {
		return this.dataExportService.request(account.id, dto.password, dto.twoStepCode);
	}

	@Get('latest')
	async latest(@CurrentAccount() account: Account): Promise<LatestDataExportResponse> {
		return {export: await this.dataExportService.latest(account.id)};
	}

	@Get(':id/file')
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	async file(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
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
