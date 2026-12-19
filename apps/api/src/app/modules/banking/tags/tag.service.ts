import {BadRequestException, ConflictException, Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type PeriodScopable,
	type PeriodSpendingQuery,
	type ScopedTagSpending,
	type TagColor,
	type Tag as TagResponse,
	type TagSaveRequest,
	type TagSpending,
	type TagUpdateRequest,
	type TagWithCount,
	nextTagColor,
} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	PERIOD_SPENDING_FUTURE_PERIOD,
	TAG_MERGE_SAME,
	TAG_NAME_TAKEN,
	TAG_NOT_FOUND,
} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {leaveEditedRowsOutOfUndo, lockOwnerCorrections} from '../corrections/correction-records';
import {ownedBankAccountSql, ownedTransactionSql} from '../owned-rows-sql';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	SQL_BASE_AMOUNT,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
} from '../services/bank-transaction-filters';
import {DataCoverageService} from '../services/data-coverage.service';
import {ImportedRowRecordsRegistry} from '../services/imported-row-records';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	askedPeriod,
	reportCalendar,
} from '../services/report-scope.service';
import {formatCents} from '../summary/bank-transaction-summary';
import {periodGrid} from '../summary/calendar';
import {type Report, compareReportPeriod} from '../summary/report-scope';
import {type ComparedPeriod, addUpSpending, comparePeriod, compareSpending} from '../summary/spending-comparison';
import {Tag} from './tag.entity';

@Injectable()
export class TagService {
	constructor(
		@InjectRepository(Tag) private readonly tagRepository: Repository<Tag>,
		@InjectRepository(BankTransaction) private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly dataCoverageService: DataCoverageService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async findAll(accountId: Account['id']): Promise<TagWithCount[]> {
		return findTagsWithCount(this.tagRepository.manager, accountId);
	}

	async getSpending(
		owner: ReportingOwner & ReportOwner,
		query: PeriodSpendingQuery & {scope?: undefined},
	): Promise<TagSpending>;
	async getSpending(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<PeriodSpendingQuery, PeriodKeys>,
	): Promise<TagSpending | ScopedTagSpending>;
	async getSpending(
		owner: ReportingOwner & ReportOwner,
		{scope, ...own}: PeriodScopable<PeriodSpendingQuery, PeriodKeys>,
	): Promise<TagSpending | ScopedTagSpending> {
		const query = askedPeriod(own, scope);
		const {period, asOf} = query;
		const grid = periodGrid(query, reportCalendar(owner, scope));
		if (grid.startOf(period) > asOf) throw new BadRequestException(PERIOD_SPENDING_FUTURE_PERIOD);
		if (!scope) {
			const coveredDays = await this.dataCoverageService.findCoveredDays(owner, asOf);
			return (await this.addUp(owner, comparePeriod({grid, period, asOf}, coveredDays))).spending;
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {known, ...compared} = await compareReportPeriod(report, {grid, period, asOf}, (periods) =>
			this.reportScopeService.findStoredPeriods(owner.id, report, periods),
		);
		const {spending, tags, current, earlier} = await this.addUp(owner, compared, report.bankAccountIds);
		return {
			...spending,
			tagged: known ? spending.tagged : null,
			unspentTags: tags.flatMap((tag) => {
				const byPeriod = earlier.get(tag.id);
				if (current.get(tag.id) || ![...(byPeriod?.values() ?? [])].some((cents) => cents > 0n)) return [];
				return [{...toResponse(tag), ...compareSpending(0n, compared.periods, byPeriod)}];
			}),
			scope: report.describe({start: compared.start, end: compared.end}, compared.from),
		};
	}

	private async addUp(owner: ReportingOwner, compared: ComparedPeriod, bankAccountIds?: Report['bankAccountIds']) {
		const {interval, start, end, through, periods} = compared;
		const [tags, rows, tagged, spentBefore] = await Promise.all([
			this.tagRepository.find({where: {accountId: owner.id}}),
			through ? this.findSpending(owner.id, compared.from, through, bankAccountIds) : [],
			through ? this.findTaggedTotal(owner.id, start, through, bankAccountIds) : 0n,
			this.findSpendingTags(owner.id, addDays(start, -1), bankAccountIds),
		]);
		const {current, earlier} = addUpSpending(compared, rows);
		const spending: TagSpending = {
			baseCurrency: totalsCurrency(owner),
			interval,
			start,
			end,
			through,
			tagged: formatCents(tagged),
			tags: tags
				.map((tag) => ({tag, cents: current.get(tag.id) ?? 0n}))
				.filter(({cents}) => cents !== 0n)
				.sort((left, right) => {
					if (left.cents !== right.cents) return left.cents > right.cents ? -1 : 1;
					return left.tag.name.localeCompare(right.tag.name);
				})
				.map(({tag, cents}) => ({
					...toResponse(tag),
					isNew: !spentBefore.has(tag.id),
					...compareSpending(cents, periods, earlier.get(tag.id)),
				})),
		};
		return {spending, tags, current, earlier};
	}

	private async findSpending(
		accountId: Account['id'],
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
	) {
		const rows = await this.createTaggedSpendingQuery(accountId, {from, to}, bankAccountIds)
			.select('tagged."tagId"', 'key')
			.addSelect(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.addSelect(`COALESCE(SUM(ROUND(-${SQL_BASE_AMOUNT} * 100)), 0)::text`, 'spent')
			.groupBy('1')
			.addGroupBy('2')
			.getRawMany<{key: string; date: string; spent: string}>();
		return rows.map(({key, date, spent}) => ({key, date, cents: BigInt(spent)}));
	}

	private async findTaggedTotal(
		accountId: Account['id'],
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
	) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}, cashFlows: ['SPENDING']});
		const row = await query
			.andWhere(
				'EXISTS (SELECT 1 FROM "bank_transaction_tags" tagged WHERE tagged."transactionId" = "transaction"."id")',
			)
			.select(`COALESCE(SUM(ROUND(-${SQL_BASE_AMOUNT} * 100)), 0)::text`, 'spent')
			.getRawOne<{spent: string}>();
		return BigInt(row!.spent);
	}

	private async findSpendingTags(accountId: Account['id'], to: string, bankAccountIds: Report['bankAccountIds']) {
		const rows = await this.createTaggedSpendingQuery(accountId, {to}, bankAccountIds)
			.select('tagged."tagId"', 'key')
			.distinct()
			.getRawMany<{key: string}>();
		return new Set(rows.map(({key}) => key));
	}

	private createTaggedSpendingQuery(
		accountId: Account['id'],
		date: {from?: string; to: string},
		bankAccountIds: Report['bankAccountIds'],
	) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds).innerJoin(
			'bank_transaction_tags',
			'tagged',
			'tagged."transactionId" = "transaction"."id"',
		);
		applyBankTransactionFilters(query, {date, cashFlows: ['SPENDING']});
		return query;
	}

	async create(accountId: Account['id'], {name, color}: TagSaveRequest): Promise<TagResponse> {
		return this.tagRepository.manager.transaction(async (manager) => {
			await assertNameFree(manager, accountId, name, null);
			const tag = await manager
				.getRepository(Tag)
				.save({accountId, name, color: color ?? (await nextColor(manager, accountId))});
			return toResponse(tag);
		});
	}

	async update(accountId: Account['id'], id: Tag['id'], changes: TagUpdateRequest): Promise<TagResponse> {
		return this.tagRepository.manager.transaction(async (manager) => {
			const tag = await findOwnedTag(manager, accountId, id);
			if (changes.name !== undefined) await assertNameFree(manager, accountId, changes.name, tag.id);
			await manager.getRepository(Tag).update(
				{id: tag.id, accountId},
				{
					...(changes.name !== undefined && {name: changes.name}),
					...(changes.color !== undefined && {color: changes.color}),
				},
			);
			return toResponse(await findOwnedTag(manager, accountId, id));
		});
	}

	// apps/api/docs/corrections-and-undo.md, "Locks": a tag merge locks the rows carrying the merged tag before both tags.
	async merge(accountId: Account['id'], id: Tag['id'], intoId: Tag['id']): Promise<TagWithCount> {
		if (id === intoId) throw new BadRequestException(TAG_MERGE_SAME);
		return this.tagRepository.manager.transaction(async (manager) => {
			await assertOwnedTags(manager, accountId, [id, intoId]);
			await lockOwnerCorrections(manager, accountId);
			const lockRowsWithTag = () =>
				manager.query<Array<{id: string}>>(
					`SELECT "id" FROM "bank_transactions" WHERE "id" IN (
						SELECT tagged."transactionId" FROM "bank_transaction_tags" tagged
						JOIN "tags" tag ON tag."id" = tagged."tagId"
						WHERE tagged."tagId" = $2 AND tag."accountId" = $1
					) AND ${ownedBankAccountSql('$1')} ORDER BY "id" FOR UPDATE`,
					[accountId, id],
				);
			await lockRowsWithTag();
			const owned: unknown[] = await manager.query(
				`SELECT 1 FROM "tags" WHERE "accountId" = $1 AND "id" IN ($2, $3) ORDER BY "id" FOR UPDATE`,
				[accountId, id, intoId],
			);
			if (owned.length !== 2) throw new NotFoundException(TAG_NOT_FOUND);
			const tagged = await lockRowsWithTag();
			await manager.query(
				`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
				SELECT tagged."transactionId", $3 FROM "bank_transaction_tags" tagged
				JOIN "tags" tag ON tag."id" = tagged."tagId"
				WHERE tagged."tagId" = $2 AND tag."accountId" = $1
					AND ${ownedTransactionSql('$1', 'tagged."transactionId"')}
				ON CONFLICT DO NOTHING`,
				[accountId, id, intoId],
			);
			await leaveEditedRowsOutOfUndo(
				manager,
				accountId,
				tagged.map((row) => row.id),
			);
			await this.importedRowRecords.records.replaceSavedTag(manager, accountId, id, intoId);
			await manager.getRepository(Tag).delete({id, accountId});
			const [kept] = await findTagsWithCount(manager, accountId, intoId);
			return kept;
		});
	}

	async delete(accountId: Account['id'], id: Tag['id']): Promise<void> {
		await assertOwnedTags(this.tagRepository.manager, accountId, [id]);
		await this.tagRepository.manager.transaction(async (manager) => {
			await lockOwnerCorrections(manager, accountId);
			const tagged = await manager.query<Array<{transactionId: string}>>(
				`SELECT tagged."transactionId" FROM "bank_transaction_tags" tagged
				WHERE tagged."tagId" = $2 AND ${ownedTransactionSql('$1', 'tagged."transactionId"')}`,
				[accountId, id],
			);
			const result = await manager.getRepository(Tag).delete({id, accountId});
			if (!result.affected) throw new NotFoundException(TAG_NOT_FOUND);
			await leaveEditedRowsOutOfUndo(
				manager,
				accountId,
				tagged.map((row) => row.transactionId),
			);
		});
	}

	async findForTransactions(
		accountId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Map<string, TagResponse[]>> {
		const tags = new Map<string, TagResponse[]>(transactionIds.map((id) => [id, []]));
		if (transactionIds.length === 0) return tags;
		const rows: Array<TagResponse & {transactionId: string}> = await this.tagRepository.query(
			`SELECT tagged."transactionId", tag."id", tag."name", tag."color"
			FROM "bank_transaction_tags" tagged
			JOIN "tags" tag ON tag."id" = tagged."tagId"
			WHERE tag."accountId" = $1 AND tagged."transactionId" = ANY($2::uuid[])
			ORDER BY LOWER(tag."name"), tag."name", tag."id"`,
			[accountId, transactionIds],
		);
		for (const {transactionId, ...tag} of rows) tags.get(transactionId)?.push(tag);
		return tags;
	}

	async assertOwned(accountId: Account['id'], ids: readonly string[]): Promise<void> {
		await assertOwnedTags(this.tagRepository.manager, accountId, ids);
	}

	async setTransactionTags(
		manager: EntityManager,
		accountId: Account['id'],
		transactionId: string,
		tagIds: readonly string[],
	): Promise<void> {
		const ids = [...new Set(tagIds)];
		await lockOwnerCorrections(manager, accountId);
		await manager.query(
			`SELECT 1 FROM "bank_transactions" transaction
			JOIN "bank_accounts" account ON account."id" = transaction."bankAccountId"
			JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"
			WHERE transaction."id" = $1 AND connection."accountId" = $2
			FOR UPDATE OF transaction`,
			[transactionId, accountId],
		);
		await assertOwnedTags(manager, accountId, ids);
		const [removed] = await manager.query<[unknown[], number]>(
			`DELETE FROM "bank_transaction_tags" tagged USING "tags" tag
			WHERE tag."id" = tagged."tagId" AND tag."accountId" = $3
				AND tagged."transactionId" = $1 AND NOT (tagged."tagId" = ANY($2::uuid[]))
				AND ${ownedTransactionSql('$3', 'tagged."transactionId"')}
			RETURNING tagged."tagId"`,
			[transactionId, ids, accountId],
		);
		const added = await manager.query<unknown[]>(
			`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
			SELECT $1, tag."id" FROM "tags" tag
			WHERE tag."accountId" = $3 AND tag."id" = ANY($2::uuid[]) AND ${ownedTransactionSql('$3', '$1::uuid')}
			ON CONFLICT DO NOTHING
			RETURNING "tagId"`,
			[transactionId, ids, accountId],
		);
		if (removed.length + added.length > 0) await leaveEditedRowsOutOfUndo(manager, accountId, [transactionId]);
	}

	async tagTransactions(
		manager: EntityManager,
		accountId: Account['id'],
		transactionIds: readonly string[],
		tagId: string,
	): Promise<string[]> {
		await assertOwnedTags(manager, accountId, [tagId]);
		// PostgreSQL: INSERT … RETURNING answers with the inserted rows alone.
		const rows = await manager.query<Array<{transactionId: string}>>(
			`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId")
			SELECT transaction."id", $2 FROM "bank_transactions" transaction
			JOIN "bank_accounts" account ON account."id" = transaction."bankAccountId"
			JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"
			WHERE transaction."id" = ANY($1::uuid[]) AND connection."accountId" = $3
			ON CONFLICT DO NOTHING
			RETURNING "transactionId"`,
			[transactionIds, tagId, accountId],
		);
		return rows.map(({transactionId}) => transactionId);
	}
}

const toResponse = ({id, name, color}: Pick<Tag, 'id' | 'name' | 'color'>): TagResponse => ({id, name, color});

async function findTagsWithCount(
	manager: EntityManager,
	accountId: Account['id'],
	id?: Tag['id'],
): Promise<TagWithCount[]> {
	return manager.query(
		`SELECT tag."id", tag."name", tag."color", COUNT(tagged."transactionId")::int AS "transactionCount"
		FROM "tags" tag
		LEFT JOIN "bank_transaction_tags" tagged ON tagged."tagId" = tag."id"
		WHERE tag."accountId" = $1 AND ($2::uuid IS NULL OR tag."id" = $2)
		GROUP BY tag."id"
		ORDER BY LOWER(tag."name"), tag."name", tag."id"`,
		[accountId, id ?? null],
	);
}

async function nextColor(manager: EntityManager, accountId: Account['id']): Promise<TagColor> {
	const tags = await manager.getRepository(Tag).find({select: {color: true}, where: {accountId}});
	return nextTagColor(tags.map((tag) => tag.color));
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
