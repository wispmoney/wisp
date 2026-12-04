import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DataSource, EntityManager, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../../bank-transaction.entity';
import {buildPostgresValuesList, chunkArray} from '../../banking.utils';
import {claimableCondition, modelCategorizableSql} from '../category-fields';
import {AiPlan, AllowanceSize, aiPlanOf, allowanceOn, refillDateFor} from './ai-allowance';

const STAMP_CHUNK_SIZE = 1000;

type OwnerAllowance = Pick<Account, 'bankSyncEnabled' | 'aiAllowanceBalance' | 'aiAllowanceUpdatedOn'>;

/** A row the model may categorize, as the allowance ranks it. */
type RankedRow = {id: string; accountId: string; rerun: boolean};

/**
 * The one place that decides how many rows an account may send to the model (`docs/categorization.md`, "AI
 * allowance"). The scheduler asks it before enqueueing, and the worker's claim reserves units through it, so no path
 * categorizes past an account's allowance. Rows marked by an operator re-run take no units.
 */
@Injectable()
export class AiLimitsService {
	constructor(
		private readonly dataSource: DataSource,
		@InjectRepository(BankTransaction)
		private readonly transactions: Repository<BankTransaction>,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	/**
	 * Which rows to send now: the given rows and their owners' waiting rows, newest first up to each owner's allowance.
	 * Every row past it is stamped with the day it fits; given rows the model has no work for pass through unchanged,
	 * for the claim to skip.
	 */
	async admit(transactionIds: readonly string[]): Promise<string[]> {
		if (transactionIds.length === 0) return [];
		const today = this.today();
		const rows = await this.rankCandidates(transactionIds);
		const candidateIds = new Set(rows.map(({id}) => id));
		const owners = await this.loadOwners([...new Set(rows.map(({accountId}) => accountId))]);

		const admitted: string[] = [];
		const waiting: Array<{id: string; until: string}> = [];
		const left = new Map<string, {available: number; position: number}>();
		for (const row of rows) {
			const owner = owners.get(row.accountId)!;
			const size = this.sizeOf(aiPlanOf(owner));
			const state = left.get(row.accountId) ?? {available: this.balanceOf(owner, size, today), position: 0};
			left.set(row.accountId, state);
			if (row.rerun) admitted.push(row.id);
			else if (state.available > 0) {
				state.available -= 1;
				admitted.push(row.id);
			} else waiting.push({id: row.id, until: refillDateFor(state.position++, size, today)});
		}
		await this.stampWaiting(waiting);
		return [...transactionIds.filter((id) => !candidateIds.has(id)), ...admitted];
	}

	/**
	 * Reserves one unit for each row that is not an operator re-run, newest first per owner; the rows past an owner's
	 * allowance are refused. Each owner's balance is read and written under its account row's lock, so concurrent
	 * claims never spend the same units.
	 */
	async reserve(rows: readonly BankTransaction[]): Promise<{granted: BankTransaction[]; refused: BankTransaction[]}> {
		const granted = rows.filter((row) => !holdsUnit(row));
		const refused: BankTransaction[] = [];
		const today = this.today();
		for (const [accountId, paying] of groupByOwner(rows.filter(holdsUnit))) {
			const newestFirst = [...paying].sort(newestFirstOrder);
			await this.dataSource.transaction(async (manager) => {
				const owner = await this.lockOwner(manager, accountId);
				// A deleted account's rows are gone with it.
				const available = owner ? this.balanceOf(owner, this.sizeOf(aiPlanOf(owner)), today) : 0;
				const take = Math.min(available, newestFirst.length);
				granted.push(...newestFirst.slice(0, take));
				refused.push(...newestFirst.slice(take));
				if (take > 0) await this.writeBalance(manager, accountId, available - take, today);
			});
		}
		return {granted, refused};
	}

	/** Gives back the units of reserved rows whose result was not applied: a failed call, or a row skipped after its claim. */
	async release(rows: readonly BankTransaction[]): Promise<void> {
		const today = this.today();
		for (const [accountId, paying] of groupByOwner(rows.filter(holdsUnit))) {
			await this.dataSource.transaction(async (manager) => {
				const owner = await this.lockOwner(manager, accountId);
				if (!owner) return;
				const size = this.sizeOf(aiPlanOf(owner));
				const balance = this.balanceOf(owner, size, today);
				const restored = Math.max(balance, Math.min(size.max, balance + paying.length));
				await this.writeBalance(manager, accountId, restored, today);
			});
		}
	}

	private today(): string {
		return dateInAppTimeZone(this.clock.now());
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

	/** The given rows and their owners' waiting rows that the model still has to categorize, newest first per owner. */
	private async rankCandidates(transactionIds: readonly string[]): Promise<RankedRow[]> {
		const claimable = claimableCondition('transaction');
		const ids = [...transactionIds];
		return this.transactions
			.createQueryBuilder('transaction')
			.innerJoin('transaction.bankAccount', 'bankAccount')
			.innerJoin('bankAccount.bankConnection', 'connection')
			.select('transaction.id', 'id')
			.addSelect('connection.accountId', 'accountId')
			.addSelect('transaction.categoryRerunAt IS NOT NULL', 'rerun')
			.where(
				`(transaction.id = ANY(CAST(:ids AS uuid[])) OR (transaction."categoryWaitingUntil" IS NOT NULL AND connection."accountId" IN (
					SELECT c."accountId" FROM bank_transactions t
					JOIN bank_accounts a ON a.id = t."bankAccountId"
					JOIN bank_connections c ON c.id = a."bankConnectionId"
					WHERE t.id = ANY(CAST(:ids AS uuid[])))))`,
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

	/** Only rows still waiting for the model are stamped; one claimed or categorized meanwhile keeps its state. */
	private async stampWaiting(waiting: ReadonlyArray<{id: string; until: string}>): Promise<void> {
		for (const batch of chunkArray(waiting, STAMP_CHUNK_SIZE)) {
			const values = buildPostgresValuesList(
				batch.map(({id, until}) => [id, until]),
				['uuid', 'date'],
			);
			await this.dataSource.query(
				`UPDATE "bank_transactions" SET "categoryWaitingUntil" = change."until"
				FROM (VALUES ${values.sql}) AS change("id", "until")
				WHERE "bank_transactions"."id" = change."id"
					AND "categoryWaitingUntil" IS DISTINCT FROM change."until"
					AND "categoryStatus" IN ('PENDING', 'FAILED') AND ${modelCategorizableSql()}`,
				values.parameters,
			);
		}
	}

	private async lockOwner(manager: EntityManager, accountId: string): Promise<OwnerAllowance | undefined> {
		const [owner] = await manager.query<OwnerAllowance[]>(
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
		await manager.query(
			`UPDATE "accounts" SET "aiAllowanceBalance" = $2, "aiAllowanceUpdatedOn" = $3 WHERE "id" = $1`,
			[accountId, balance, today],
		);
	}
}

function holdsUnit(row: Pick<BankTransaction, 'categoryRerunAt'>): boolean {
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
