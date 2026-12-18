import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Query,
	UseInterceptors,
} from '@nestjs/common';
import type {ScopedTagSpending, Tag, TagSpending, TagWithCount} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {TagService} from '../tags/tag.service';
import {TagMergeDto, TagSaveDto, TagUpdateDto} from './dtos/notes-and-tags.dto';
import {ScopablePeriodSpendingQueryDto} from './dtos/report-scope-query.dto';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

@Controller('tags')
export class TagController {
	constructor(private readonly tagService: TagService) {}

	@Get()
	@TokenReadable()
	findAll(@CurrentAccount() account: Account): Promise<TagWithCount[]> {
		return this.tagService.findAll(account.id);
	}

	@Get('spending')
	@TokenReadable()
	@UseInterceptors(TotalsCurrencyInterceptor)
	getSpending(
		@CurrentAccount() account: Account,
		@Query() query: ScopablePeriodSpendingQueryDto,
	): Promise<TagSpending | ScopedTagSpending> {
		return this.tagService.getSpending(account, query);
	}

	@Post()
	create(@CurrentAccount() account: Account, @Body() dto: TagSaveDto): Promise<Tag> {
		return this.tagService.create(account.id, {name: dto.name, color: dto.color});
	}

	@Patch(':id')
	update(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: TagUpdateDto,
	): Promise<Tag> {
		return this.tagService.update(account.id, id, {name: dto.name, color: dto.color});
	}

	@Post(':id/merge')
	@HttpCode(200)
	merge(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: TagMergeDto,
	): Promise<TagWithCount> {
		return this.tagService.merge(account.id, id, dto.intoTagId);
	}

	@Delete(':id')
	@HttpCode(204)
	async delete(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
	): Promise<void> {
		await this.tagService.delete(account.id, id);
	}
}
