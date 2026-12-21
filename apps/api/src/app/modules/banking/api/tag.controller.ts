import {Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseInterceptors} from '@nestjs/common';
import {
	type PeriodScopable,
	type PeriodSpendingQuery,
	type ReportPeriodQuery,
	type ScopedTagSpending,
	type Tag,
	type TagMergeRequest,
	type TagSaveRequest,
	type TagUpdateRequest,
	type TagWithCount,
	scopablePeriodSpendingQuerySchema,
	tagMergeRequestSchema,
	tagSaveRequestSchema,
	tagUpdateRequestSchema,
} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {TagService} from '../tags/tag.service';
import {UUID_PIPE} from './pipes/uuid.pipe';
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
		@Query(new ZodValidationPipe(scopablePeriodSpendingQuerySchema))
		query: PeriodScopable<PeriodSpendingQuery, keyof ReportPeriodQuery>,
	): Promise<ScopedTagSpending> {
		return this.tagService.getSpending(account, query);
	}

	@Post()
	create(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(tagSaveRequestSchema)) dto: TagSaveRequest,
	): Promise<Tag> {
		return this.tagService.create(account.id, {name: dto.name, color: dto.color});
	}

	@Patch(':id')
	update(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(tagUpdateRequestSchema)) dto: TagUpdateRequest,
	): Promise<Tag> {
		return this.tagService.update(account.id, id, {name: dto.name, color: dto.color});
	}

	@Post(':id/merge')
	@HttpCode(200)
	merge(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(tagMergeRequestSchema)) dto: TagMergeRequest,
	): Promise<TagWithCount> {
		return this.tagService.merge(account.id, id, dto.intoTagId);
	}

	@Delete(':id')
	@HttpCode(204)
	async delete(@CurrentAccount() account: Account, @Param('id', UUID_PIPE) id: string): Promise<void> {
		await this.tagService.delete(account.id, id);
	}
}
