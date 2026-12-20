import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	NotFoundException,
	Param,
	Patch,
	Post,
	Put,
	Query,
	Req,
	Res,
	UseGuards,
	UseInterceptors,
} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type BankAccount,
	type BankAccountJoinCandidate,
	type BankAccountJoinRequest,
	type BankAccountRemoveRequest,
	type BankConnection,
	type BankConnectionAspsp,
	type BankConnectionAuthorizationRequest,
	type BankConnectionAuthorizationResponse,
	type BankConnectionCallbackQuery,
	type BankConnectionRemoveRequest,
	type BankConnectionTransactionsQuery,
	type BankConnectionTransactionsResponse,
	type BankSyncRun,
	type DataCoverage,
	type HomeReadQuery,
	type SetBankAccountBalanceRequest,
	type UpdateBankAccountRequest,
	bankAccountJoinRequestSchema,
	bankAccountRemoveRequestSchema,
	bankConnectionAuthorizationRequestSchema,
	bankConnectionCallbackQuerySchema,
	bankConnectionRemoveRequestSchema,
	bankConnectionTransactionsQuerySchema,
	homeReadQuerySchema,
	setBankAccountBalanceRequestSchema,
	updateBankAccountRequestSchema,
} from '@wisp/contracts';
import {Request, Response} from 'express';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {Public} from '@modules/auth/decorators/public.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {BankingSyncCooldownError} from '../errors/banking-sync-cooldown.error';
import {BankAccountJoinUndoService} from '../join-undo/bank-account-join-undo.service';
import {AspspCatalogService} from '../services/aspsp-catalog.service';
import {BankAccountJoinService} from '../services/bank-account-join.service';
import {BankAccountSettingsService} from '../services/bank-account-settings.service';
import {BankAuthorizationService} from '../services/bank-authorization.service';
import {BankConnectionQueryService} from '../services/bank-connection-query.service';
import {BankConnectionRemovalService} from '../services/bank-connection-removal.service';
import {BankTransactionService} from '../services/bank-transaction.service';
import {BankingSyncService} from '../services/banking-sync.service';
import {DataCoverageService} from '../services/data-coverage.service';
import {FileAccountBalanceService} from '../services/file-account-balance.service';
import {BankSyncGuard} from './bank-sync.guard';
import {BANKING_ACCOUNT_NOT_FOUND} from './constants/banking-messages.constants';
import {BROWSING_THROTTLE} from './constants/throttle.constants';
import {UUID_PIPE} from './pipes/uuid.pipe';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

@UseInterceptors(TotalsCurrencyInterceptor)
@Controller('bank-connections')
export class BankConnectionController {
	constructor(
		private readonly aspspCatalogService: AspspCatalogService,
		private readonly bankAccountJoinService: BankAccountJoinService,
		private readonly bankAccountJoinUndoService: BankAccountJoinUndoService,
		private readonly bankAccountSettingsService: BankAccountSettingsService,
		private readonly bankAuthorizationService: BankAuthorizationService,
		private readonly bankConnectionQueryService: BankConnectionQueryService,
		private readonly bankConnectionRemovalService: BankConnectionRemovalService,
		private readonly bankTransactionService: BankTransactionService,
		private readonly bankingSyncService: BankingSyncService,
		private readonly configurationService: ConfigurationService,
		private readonly fileAccountBalanceService: FileAccountBalanceService,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	@Post('authorize')
	@UseGuards(BankSyncGuard)
	@HttpCode(201)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	startAuthorization(
		@Body(new ZodValidationPipe(bankConnectionAuthorizationRequestSchema)) dto: BankConnectionAuthorizationRequest,
		@CurrentAccount() account: Account,
	): Promise<BankConnectionAuthorizationResponse> {
		return this.bankAuthorizationService.startAuthorization(account.id, dto);
	}

	@Get('aspsps')
	@UseGuards(BankSyncGuard)
	getSupportedAspsps(): Promise<BankConnectionAspsp[]> {
		return this.aspspCatalogService.findSupportedAspsps();
	}

	@Get()
	@TokenReadable()
	getConnections(@CurrentAccount() account: Account): Promise<BankConnection[]> {
		return this.bankConnectionQueryService.findAll(account);
	}

	@Get('coverage')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getCoverage(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(homeReadQuerySchema)) query: HomeReadQuery,
	): Promise<DataCoverage> {
		return this.dataCoverageService.getCoverage(account, query.asOf);
	}

	@Get('join-candidates')
	getJoinCandidates(@CurrentAccount() account: Account): Promise<BankAccountJoinCandidate[]> {
		return this.bankAccountJoinService.findCandidates(account.id);
	}

	@Post('join')
	@HttpCode(204)
	async joinAccounts(
		@Body(new ZodValidationPipe(bankAccountJoinRequestSchema)) dto: BankAccountJoinRequest,
		@CurrentAccount() account: Account,
	): Promise<void> {
		await this.bankAccountJoinService.join(account.id, dto);
	}

	@Post('join/undo/:undoId')
	@HttpCode(204)
	async undoJoin(@CurrentAccount() account: Account, @Param('undoId', UUID_PIPE) undoId: string): Promise<void> {
		await this.bankAccountJoinUndoService.undo(account.id, undoId);
	}

	@Post(':connectionId/refresh')
	@UseGuards(BankSyncGuard)
	@HttpCode(200)
	async refreshConnection(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@CurrentAccount() account: Account,
		@Req() request: Request,
		@Res({passthrough: true}) response: Response,
	): Promise<BankSyncRun | null> {
		const abortController = new AbortController();
		const abort = () => abortController.abort();
		const close = () => {
			if (!response.writableFinished) abort();
		};
		request.once('aborted', abort);
		response.once('close', close);
		if (request.aborted || response.destroyed) abort();
		try {
			const run = await this.bankingSyncService.synchronizeManually(
				account.id,
				connectionId,
				{
					ipAddress: request.ip ?? '',
					userAgent: request.get('User-Agent'),
				},
				abortController.signal,
			);
			if (!run) response.status(204);
			return run;
		} catch (error) {
			if (error instanceof BankingSyncCooldownError) response.setHeader('Retry-After', error.retryAfterSeconds);
			throw error;
		} finally {
			request.off('aborted', abort);
			response.off('close', close);
		}
	}

	@Put(':connectionId/accounts/:accountId/balance')
	async setAccountBalance(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@Param('accountId', UUID_PIPE) accountId: string,
		@Body(new ZodValidationPipe(setBankAccountBalanceRequestSchema)) dto: SetBankAccountBalanceRequest,
		@CurrentAccount() account: Account,
	): Promise<BankAccount> {
		await this.fileAccountBalanceService.setStatedBalance(account, connectionId, accountId, dto.amount);
		return this.findAccount(account, connectionId, accountId);
	}

	@Patch(':connectionId/accounts/:accountId')
	async updateAccount(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@Param('accountId', UUID_PIPE) accountId: string,
		@Body(new ZodValidationPipe(updateBankAccountRequestSchema)) dto: UpdateBankAccountRequest,
		@CurrentAccount() account: Account,
	): Promise<BankAccount> {
		await this.bankAccountSettingsService.update(account.id, connectionId, accountId, dto);
		return this.findAccount(account, connectionId, accountId);
	}

	@Delete(':connectionId/accounts/:accountId')
	@HttpCode(204)
	async removeAccount(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@Param('accountId', UUID_PIPE) accountId: string,
		@Body(new ZodValidationPipe(bankAccountRemoveRequestSchema)) _dto: BankAccountRemoveRequest,
		@CurrentAccount() account: Account,
	) {
		await this.bankAccountSettingsService.removeFileAccount(account.id, connectionId, accountId);
	}

	@Delete(':connectionId')
	@HttpCode(204)
	async removeConnection(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@Body(new ZodValidationPipe(bankConnectionRemoveRequestSchema)) dto: BankConnectionRemoveRequest,
		@CurrentAccount() account: Account,
	) {
		await this.bankConnectionRemovalService.removeConnection(account.id, connectionId, {
			confirmation: dto.confirmation,
			keepAccounts: dto.keepAccounts === true,
		});
	}

	@Public()
	@Get('callback')
	async handleCallback(
		@Query(new ZodValidationPipe(bankConnectionCallbackQuerySchema)) query: BankConnectionCallbackQuery,
		@Res() response: Response,
	) {
		const result = await this.bankAuthorizationService.handleCallback(query);

		const redirectUrl = createWebUrl('/accounts', this.configurationService.get('WEB_BASE_URL'), {result});
		return response.redirect(302, redirectUrl);
	}

	@Get(':connectionId/transactions')
	getTransactions(
		@Param('connectionId', UUID_PIPE) connectionId: string,
		@Query(new ZodValidationPipe(bankConnectionTransactionsQuerySchema))
		query: Required<BankConnectionTransactionsQuery>,
		@CurrentAccount() account: Account,
	): Promise<BankConnectionTransactionsResponse> {
		return this.bankTransactionService.findAllByConnectionId(account.id, connectionId, query.limit);
	}

	private async findAccount(account: Account, connectionId: string, accountId: string): Promise<BankAccount> {
		const found = await this.bankConnectionQueryService.findAccount(account, connectionId, accountId);
		if (!found) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
		return found;
	}
}
