import {ConflictException, Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {Tag as TagResponse, TagWithCount} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {TAG_NAME_TAKEN, TAG_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {Tag} from './tag.entity';

@Injectable()
export class TagService {
	constructor(@InjectRepository(Tag) private readonly tagRepository: Repository<Tag>) {}

	/** The owner's tags by name, each with how many of the owner's transactions carry it. */
	async findAll(accountId: Account['id']): Promise<TagWithCount[]> {
		const rows: Array<{id: string; name: string; transactionCount: number}> = await this.tagRepository.query(
			`SELECT tag."id", tag."name", COUNT(tagged."transactionId")::int AS "transactionCount"
			FROM "tags" tag
			LEFT JOIN "bank_transaction_tags" tagged ON tagged."tagId" = tag."id"
			WHERE tag."accountId" = $1
			GROUP BY tag."id"
			ORDER BY LOWER(tag."name"), tag."name", tag."id"`,
			[accountId],
		);
		return rows;
	}

	async create(accountId: Account['id'], name: string): Promise<TagResponse> {
		return this.tagRepository.manager.transaction(async (manager) => {
			await assertNameFree(manager, accountId, name, null);
			const tag = await manager.getRepository(Tag).save({accountId, name});
			return {id: tag.id, name: tag.name};
		});
	}

	async rename(accountId: Account['id'], id: Tag['id'], name: string): Promise<TagResponse> {
		return this.tagRepository.manager.transaction(async (manager) => {
			const tag = await findOwnedTag(manager, accountId, id);
			await assertNameFree(manager, accountId, name, tag.id);
			await manager.getRepository(Tag).update({id: tag.id, accountId}, {name});
			return {id: tag.id, name};
		});
	}

	/** Deleting a tag takes it off every transaction that carries it. */
	async delete(accountId: Account['id'], id: Tag['id']): Promise<void> {
		const result = await this.tagRepository.delete({id, accountId});
		if (!result.affected) throw new NotFoundException(TAG_NOT_FOUND);
	}

	/** Each transaction's tags by name; every id is the owner's row, which the caller has read already. */
	async findForTransactions(
		accountId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Map<string, TagResponse[]>> {
		const tags = new Map<string, TagResponse[]>(transactionIds.map((id) => [id, []]));
		if (transactionIds.length === 0) return tags;
		const rows: Array<{transactionId: string; id: string; name: string}> = await this.tagRepository.query(
			`SELECT tagged."transactionId", tag."id", tag."name"
			FROM "bank_transaction_tags" tagged
			JOIN "tags" tag ON tag."id" = tagged."tagId"
			WHERE tag."accountId" = $1 AND tagged."transactionId" = ANY($2::uuid[])
			ORDER BY LOWER(tag."name"), tag."name", tag."id"`,
			[accountId, transactionIds],
		);
		for (const {transactionId, id, name} of rows) tags.get(transactionId)?.push({id, name});
		return tags;
	}

	/** Gives the owner's row exactly these tags; a tag that is not the owner's refuses the request (404). */
	async setTransactionTags(
		manager: EntityManager,
		accountId: Account['id'],
		transactionId: string,
		tagIds: readonly string[],
	): Promise<void> {
		const ids = [...new Set(tagIds)];
		await assertOwnedTags(manager, accountId, ids);
		await manager.query(
			`DELETE FROM "bank_transaction_tags" WHERE "transactionId" = $1 AND NOT ("tagId" = ANY($2::uuid[]))`,
			[transactionId, ids],
		);
		await manager.query(
			`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
			SELECT $1, tag_id FROM unnest($2::uuid[]) tag_id
			ON CONFLICT DO NOTHING`,
			[transactionId, ids],
		);
	}

	/**
	 * Adds the owner's tag to the owner's rows with these ids and returns how many it tagged, so a rerun tags none. A tag
	 * that is not the owner's refuses the request (404).
	 */
	async tagTransactions(
		manager: EntityManager,
		accountId: Account['id'],
		transactionIds: readonly string[],
		tagId: string,
	): Promise<number> {
		await assertOwnedTags(manager, accountId, [tagId]);
		// INSERT … RETURNING answers with the inserted rows alone.
		const rows = await manager.query<unknown[]>(
			`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
			SELECT transaction."id", $2 FROM "bank_transactions" transaction
			JOIN "bank_accounts" account ON account."id" = transaction."bankAccountId"
			JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"
			WHERE transaction."id" = ANY($1::uuid[]) AND connection."accountId" = $3
			ON CONFLICT DO NOTHING
			RETURNING "transactionId"`,
			[transactionIds, tagId, accountId],
		);
		return rows.length;
	}
}

async function findOwnedTag(manager: EntityManager, accountId: Account['id'], id: Tag['id']): Promise<Tag> {
	const tag = await manager.getRepository(Tag).findOneBy({id, accountId});
	if (!tag) throw new NotFoundException(TAG_NOT_FOUND);
	return tag;
}

async function assertOwnedTags(manager: EntityManager, accountId: Account['id'], ids: readonly string[]) {
	if (ids.length === 0) return;
	const [{count}]: Array<{count: number}> = await manager.query(
		`SELECT COUNT(*)::int AS "count" FROM "tags" WHERE "accountId" = $1 AND "id" = ANY($2::uuid[])`,
		[accountId, ids],
	);
	if (count !== new Set(ids).size) throw new NotFoundException(TAG_NOT_FOUND);
}

/**
 * Refuses a name another of the owner's tags has in any letter case. The lock holds the owner's other name writes until
 * the caller's transaction ends, so two requests can't both find a name free.
 */
async function assertNameFree(
	manager: EntityManager,
	accountId: Account['id'],
	name: string,
	exceptId: Tag['id'] | null,
) {
	await manager.query(`SELECT pg_advisory_xact_lock(hashtext('tag-names:' || $1))`, [accountId]);
	const taken = await manager
		.getRepository(Tag)
		.createQueryBuilder('tag')
		.where('tag.accountId = :accountId', {accountId})
		.andWhere('LOWER(tag.name) = LOWER(:name)', {name})
		.andWhere(exceptId ? 'tag.id <> :exceptId' : 'TRUE', {exceptId})
		.getExists();
	if (taken) throw new ConflictException(TAG_NAME_TAKEN);
}
