import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {AiAllowance} from '@wisp/contracts';
import {DataSource, EntityManager, Repository} from 'typeorm';

import {aiCreditPeriod, aiUsageInPeriodSql} from '@core/anthropic/ai-credit-period';
import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {ConfigurationService} from '@core/config/config.service';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {accountNotFound} from '@modules/account/account-not-found';
import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../../bank-transaction.entity';
import {buildPostgresValuesList, chunkArray} from '../../banking.utils';
import {ownedBankAccountSql} from '../../owned-rows-sql';
import {QueuedRow} from '../categorization-batches';
import {claimableCondition, modelCategorizableSql} from '../category-fields';
import {AiPlan, AllowanceSize, aiPlanOf, allowanceOn, refillDateFor} from './ai-allowance';

const STAMP_CHUNK_SIZE = 1000;

type OwnerAllowance = Pick<Account, 'bankSyncEnabled' | 'aiAllowanceBalance' | 'aiAllowanceUpdatedOn'>;

type RankedRow = QueuedRow & {accountId: string; rerun: boolean};

type FreePool = {spentUsd: number; resetOn: string};

type AdmittedRows = {first: QueuedRow[]; later: QueuedRow[]};

// apps/api/docs/ai-limits.md, "AI allowance": a row reaches the model only within its account's allowance and the free pool.
@Injectable()
export class AiLimitsService {
	constructor(
		private readonly dataSource: DataSource,
		@InjectRepository(BankTransaction)
		private readonly transactions: Repository<BankTransaction>,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async admit(transactionIds: readonly string[]): Promise<AdmittedRows> {
		if (transactionIds.length === 0) return {first: [], later: []};
		const today = this.today();
		const rows = await this.rankCandidates(transactionIds);
		const candidateIds = new Set(rows.map(({id}) => id));
		const accountIds = [...new Set(rows.map(({accountId}) => accountId))];
		const [owners, newest, pool] = await Promise.all([
			this.loadOwners(accountIds),
			this.newestRowIds(accountIds),
			this.freePool(today),
		]);

		const admitted: QueuedRow[] = [];
		const waiting: Array<{id: string; until: string}> = [];
		const left = new Map<string, {available: number; position: number}>();
		for (const row of rows) {
			const owner = owners.get(row.accountId)!;
			const plan = aiPlanOf(owner);
			const size = this.sizeOf(plan);
			const state = left.get(row.accountId) ?? {available: this.balanceOf(owner, size, today), position: 0};
			left.set(row.accountId, state);
			const poolResetOn = plan === 'FREE' && this.poolHolds(pool, newest.has(row.id)) ? pool.resetOn : null;
			if (!row.rerun && state.available === 0) {
				const refillOn = refillDateFor(state.position++, size, today);
				waiting.push({id: row.id, until: poolResetOn && poolResetOn > refillOn ? poolResetOn : refillOn});
				continue;
			}
			if (!row.rerun) state.available -= 1;
			if (poolResetOn) waiting.push({id: row.id, until: poolResetOn});
			else admitted.push(row);
		}
		await this.stampWaiting(waiting);
		return {
			first: [
				...transactionIds
					.filter((id) => !candidateIds.has(id))
					.map((id) => ({id, accountId: null, merchantKey: null})),
				...admitted.filter(({id}) => newest.has(id)),
			],
			later: admitted.filter(({id}) => !newest.has(id)),
		};
	}

	async reserve(rows: readonly BankTransaction[]): Promise<{granted: BankTransaction[]; refused: BankTransaction[]}> {
		const granted: BankTransaction[] = [];
		const refused: BankTransaction[] = [];
		if (rows.length === 0) return {granted, refused};
		const today = this.today();
		const byOwner = groupByOwner(rows);
		const [newest, pool] = await Promise.all([this.newestRowIds([...byOwner.keys()]), this.freePool(today)]);
		for (const [accountId, ownerRows] of byOwner) {
			await this.dataSource.transaction(async (manager) => {
				const owner = await this.lockOwner(manager, accountId);
				if (!owner) return void refused.push(...ownerRows);
				const plan = aiPlanOf(owner);
				const sendable = ownerRows.filter(
					(row) => plan !== 'FREE' || !this.poolHolds(pool, newest.has(row.id)),
				);
				refused.push(...ownerRows.filter((row) => !sendable.includes(row)));
				granted.push(...sendable.filter((row) => !usesAllowance(row)));
				const newestFirst = sendable.filter(usesAllowance).sort(newestFirstOrder);
				if (newestFirst.length === 0) return;
				const available = this.balanceOf(owner, this.sizeOf(plan), today);
				const take = Math.min(available, newestFirst.length);
				granted.push(...newestFirst.slice(0, take));
				refused.push(...newestFirst.slice(take));
				if (take > 0) await this.writeBalance(manager, accountId, available - take, today);
			});
		}
		return {granted, refused};
	}

	async heldByPool(rows: readonly BankTransaction[]): Promise<BankTransaction[]> {
		const owners = await this.loadOwners([...groupByOwner(rows).keys()]);
		const free = rows.filter((row) => {
			const owner = owners.get(row.bankAccount.bankConnection.accountId);
			return owner && aiPlanOf(owner) === 'FREE';
		});
		if (free.length === 0) return [];
		const pool = await this.freePool(this.today());
		if (!this.poolHolds(pool, false) && !this.poolHolds(pool, true)) return [];
		const newest = await this.newestRowIds([...groupByOwner(free).keys()]);
		return free.filter((row) => this.poolHolds(pool, newest.has(row.id)));
	}

	async allowanceOf(accountId: string): Promise<AiAllowance> {
		const owner = (await this.loadOwners([accountId])).get(accountId);
		if (!owner) throw accountNotFound();
		const size = this.sizeOf(aiPlanOf(owner));
		return {left: this.balanceOf(owner, size, this.today()), ...size};
	}

	async freePoolStopped(accountId: string): Promise<boolean> {
		const owner = (await this.loadOwners([accountId])).get(accountId);
		if (!owner || aiPlanOf(owner) !== 'FREE') return false;
		return this.poolHolds(await this.freePool(this.today()), true);
	}

	async release(rows: readonly BankTransaction[]): Promise<void> {
		const today = this.today();
		for (const [accountId, paying] of groupByOwner(rows.filter(usesAllowance))) {
			await this.dataSource.transaction(async (manager) => {
				const owner = await this.lockOwner(manager, accountId);
				if (!owner) return;
				const size = this.sizeOf(aiPlanOf(owner));
				const balance = this.balanceOf(owner, size, today);
				await this.writeBalance(manager, accountId, Math.min(size.max, balance + paying.length), today);
			});
		}
	}

	async settleBeforePlanChange(manager: EntityManager, accountId: string, bankSyncEnabled: boolean): Promise<void> {
		const owner = await this.lockOwner(manager, accountId);
		if (!owner) return;
		const today = this.today();
		const settled = Math.min(
			this.balanceOf(owner, this.sizeOf(aiPlanOf(owner)), today),
			this.sizeOf(aiPlanOf({bankSyncEnabled})).max,
		);
		await this.writeBalance(manager, accountId, settled, today);
	}

	private today(): string {
		return dateInAppTimeZone(this.clock.now());
	}

	private poolHolds(pool: FreePool, amongNewest: boolean): boolean {
		const stopUsd = amongNewest
			? this.configurationService.get('AI_FREE_POOL_USD')
			: this.configurationService.get('AI_FREE_POOL_HISTORY_STOP_USD');
		return pool.spentUsd >= stopUsd;
	}

	private async freePool(today: string): Promise<FreePool> {
		const {periodStart, periodEnd, nextStart} = aiCreditPeriod(today);
		const spend = await this.dataSource
			.createQueryBuilder()
			.select('owner."bankSyncEnabled"', 'bankSyncEnabled')
			.addSelect('COALESCE(sum(usage."costUsd"), 0)', 'spentUsd')
			.from(AiUsageRecord, 'usage')
			.leftJoin(Account, 'owner', 'owner."id" = usage."accountId"')
			.where(aiUsageInPeriodSql('usage."createdAt"', ':periodStart', ':periodEnd'), {periodStart, periodEnd})
			.groupBy('owner."bankSyncEnabled"')
			.getRawMany<{bankSyncEnabled: boolean | null; spentUsd: string}>();
		const spentUsd = spend
			.filter(({bankSyncEnabled}) => bankSyncEnabled === null || aiPlanOf({bankSyncEnabled}) === 'FREE')
			.reduce((sum, row) => sum + Number(row.spentUsd), 0);
		return {spentUsd, resetOn: nextStart};
	}

	private async newestRowIds(accountIds: readonly string[]): Promise<Set<string>> {
		if (accountIds.length === 0) return new Set();
		const {rows} = await rawQuery<{id: string}>(
			this.dataSource.manager,
			`SELECT "id" FROM (
				SELECT t."id", row_number() OVER (
					PARTITION BY c."accountId" ORDER BY t."date" DESC NULLS LAST, t."createdAt" DESC, t."id"
				) AS "rank"
				FROM bank_transactions t
				JOIN bank_accounts a ON a."id" = t."bankAccountId"
				JOIN bank_connections c ON c."id" = a."bankConnectionId"
				WHERE ${ownedBankAccountSql('ANY($1::uuid[])', 't."bankAccountId"')} AND ${modelCategorizableSql('t')}
			) ranked WHERE "rank" <= $2`,
			[accountIds, this.configurationService.get('AI_FREE_POOL_NEWEST_ROWS')],
		);
		return new Set(rows.map(({id}) => id));
	}

	private sizeOf(plan: AiPlan): AllowanceSize {
		return plan === 'SUBSCRIBER'
			? {
					max: this.configurationService.get('AI_ALLOWANCE_SUBSCRIBER_MAX'),
					dailyRefill: this.configurationService.get('AI_ALLOWANCE_SUBSCRIBER_DAILY_REFILL'),
				}
			: {
					max: this.configurationService.get('AI_ALLOWANCE_FREE_MAX'),
					dailyRefill: this.configurationService.get('AI_ALLOWANCE_FREE_DAILY_REFILL'),
				};
	}

	private balanceOf(owner: OwnerAllowance, size: AllowanceSize, today: string): number {
		const stored =
			owner.aiAllowanceBalance === null || owner.aiAllowanceUpdatedOn === null
				? null
				: {balance: owner.aiAllowanceBalance, updatedOn: owner.aiAllowanceUpdatedOn};
		return allowanceOn(stored, size, today);
	}

	private async rankCandidates(transactionIds: readonly string[]): Promise<RankedRow[]> {
		const claimable = claimableCondition('transaction');
		const ids = [...transactionIds];
		return this.transactions
			.createQueryBuilder('transaction')
			.innerJoin('transaction.bankAccount', 'bankAccount')
			.innerJoin('bankAccount.bankConnection', 'connection')
			.select('transaction.id', 'id')
			.addSelect('connection.accountId', 'accountId')
			.addSelect('transaction.merchantKey', 'merchantKey')
			.addSelect('transaction.categoryRerunAt IS NOT NULL', 'rerun')
			.where(
				`(transaction.id = ANY(CAST(:ids AS uuid[])) OR (transaction."categoryWaitingUntil" IS NOT NULL AND ${ownedBankAccountSql(
					`ANY(ARRAY(
						SELECT c."accountId" FROM bank_transactions t
						JOIN bank_accounts a ON a.id = t."bankAccountId"
						JOIN bank_connections c ON c.id = a."bankConnectionId"
						WHERE t.id = ANY(CAST(:ids AS uuid[]))))`,
					'transaction."bankAccountId"',
				)}))`,
				{ids},
			)
			.andWhere(modelCategorizableSql('transaction'))
			.andWhere(claimable.sql, claimable.parameters)
			.orderBy('connection.accountId')
			.addOrderBy('transaction.date', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.createdAt', 'DESC')
			.addOrderBy('transaction.id')
			.getRawMany<RankedRow>();
	}

	private async loadOwners(accountIds: readonly string[]): Promise<Map<string, OwnerAllowance>> {
		if (accountIds.length === 0) return new Map();
		const owners = await this.dataSource.getRepository(Account).find({
			select: {id: true, bankSyncEnabled: true, aiAllowanceBalance: true, aiAllowanceUpdatedOn: true},
			where: accountIds.map((id) => ({id})),
		});
		return new Map(owners.map((owner) => [owner.id, owner]));
	}

	private async stampWaiting(waiting: ReadonlyArray<{id: string; until: string}>): Promise<void> {
		for (const batch of chunkArray(waiting, STAMP_CHUNK_SIZE)) {
			const values = buildPostgresValuesList(
				batch.map(({id, until}) => [id, until]),
				['uuid', 'date'],
			);
			await rawQuery(
				this.dataSource.manager,
				`UPDATE "bank_transactions" SET "categoryWaitingUntil" = change."until"
				FROM (VALUES ${values.sql}) AS change("id", "until")
				WHERE "bank_transactions"."id" = change."id"
					AND "categoryWaitingUntil" IS DISTINCT FROM change."until"
					AND "categoryStatus" IN ('PENDING', 'FAILED', 'SKIPPED') AND ${modelCategorizableSql()}`,
				values.parameters,
			);
		}
	}

	private async lockOwner(manager: EntityManager, accountId: string): Promise<OwnerAllowance | undefined> {
		const {
			rows: [owner],
		} = await rawQuery<OwnerAllowance>(
			manager,
			`SELECT "bankSyncEnabled", "aiAllowanceBalance", to_char("aiAllowanceUpdatedOn", 'YYYY-MM-DD') AS "aiAllowanceUpdatedOn"
			FROM "accounts" WHERE "id" = $1 FOR UPDATE`,
			[accountId],
		);
		return owner;
	}

	private async writeBalance(
		manager: EntityManager,
		accountId: string,
		balance: number,
		today: string,
	): Promise<void> {
		await manager
			.getRepository(Account)
			.update(accountId, {...KEEP_UPDATED_AT, aiAllowanceBalance: balance, aiAllowanceUpdatedOn: today});
	}
}

function usesAllowance(row: Pick<BankTransaction, 'categoryRerunAt'>): boolean {
	return row.categoryRerunAt === null;
}

function groupByOwner(rows: readonly BankTransaction[]): Map<string, BankTransaction[]> {
	const byOwner = new Map<string, BankTransaction[]>();
	for (const row of rows) {
		const accountId = row.bankAccount.bankConnection.accountId;
		byOwner.set(accountId, [...(byOwner.get(accountId) ?? []), row]);
	}
	return new Map([...byOwner].sort(([first], [second]) => first.localeCompare(second)));
}

function newestFirstOrder(first: BankTransaction, second: BankTransaction): number {
	return (
		(second.date ?? '').localeCompare(first.date ?? '') ||
		second.createdAt.getTime() - first.createdAt.getTime() ||
		first.id.localeCompare(second.id)
	);
}
