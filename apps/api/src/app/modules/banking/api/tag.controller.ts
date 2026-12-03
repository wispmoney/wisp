import {Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post} from '@nestjs/common';
import type {Tag, TagWithCount} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {TagService} from '../tags/tag.service';
import {TagSaveDto} from './dtos/notes-and-tags.dto';

@Controller('tags')
export class TagController {
	constructor(private readonly tagService: TagService) {}

	@Get()
	@TokenReadable()
	findAll(@CurrentAccount() account: Account): Promise<TagWithCount[]> {
		return this.tagService.findAll(account.id);
	}

	@Post()
	create(@CurrentAccount() account: Account, @Body() dto: TagSaveDto): Promise<Tag> {
		return this.tagService.create(account.id, dto.name);
	}

	@Patch(':id')
	rename(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: TagSaveDto,
	): Promise<Tag> {
		return this.tagService.rename(account.id, id, dto.name);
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
