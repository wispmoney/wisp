import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import {type AccountUpdateRequest, DEMO_ERROR_MESSAGES, DEMO_REFUSED_CODE} from '@wisp/contracts';
import type {Request} from 'express';
import {DataSource} from 'typeorm';

import {WispError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO, isDemo} from '@modules/account/demo-account';

const demoError = WispError.family(DEMO_ERROR_MESSAGES);
const needsRealAccount = () => demoError(403, DEMO_REFUSED_CODE);

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

// apps/api/docs/demo-accounts.md, "What a demo may do": a demo's change is refused unless it is listed here.
export const DEMO_CHANGES: ReadonlySet<string> = new Set([
	'PATCH /accounts/me',
	'DELETE /accounts/me',
	'POST /auth/logout',
	'DELETE /auth/sessions',
	'DELETE /auth/sessions/:sessionId',
	'DELETE /bank-connections/:connectionId',
	'PATCH /bank-connections/:connectionId/accounts/:accountId',
	'DELETE /bank-connections/:connectionId/accounts/:accountId',
	'PUT /bank-connections/:connectionId/accounts/:accountId/balance',
	'DELETE /bank-imports/:importId',
	'PATCH /bank-transactions/:id/category',
	'PATCH /bank-transactions/:id/left-out-of-totals',
	'PATCH /bank-transactions/:id/note',
	'PATCH /bank-transactions/:id/own-transfer',
	'PUT /bank-transactions/:id/tags',
	'POST /bank-transactions/bulk-category/preview',
	'PATCH /bank-transactions/bulk-category',
	'PATCH /bank-transactions/bulk-left-out-of-totals',
	'PATCH /bank-transactions/bulk-tag',
	'POST /bank-transactions/undo/:undoId',
	'PUT /closed-tasks',
	'PATCH /notifications/preferences',
	'PUT /notifications/subscriptions',
	'DELETE /notifications/subscriptions',
	'PATCH /recurring-series/:key/cancelled',
	'PATCH /recurring-series/:key/continuation',
	'PATCH /recurring-series/:key/hidden',
	'PUT /reporting-currency',
	'PUT /reporting-currency/closed-note',
	'POST /tags',
	'PATCH /tags/:id',
	'DELETE /tags/:id',
	'POST /tags/:id/merge',
	'POST /web-vitals',
]);

export function ensureOpenToDemo(account: Account, request: Request): void {
	if (!isDemo(account) || READS.has(request.method)) return;
	const {path} = request.route as {path: string};
	if (!DEMO_CHANGES.has(`${request.method} ${path}`)) throw needsRealAccount();
}

export function ensureDemoMaySave(account: Account, {aiCategorizationEnabled}: AccountUpdateRequest): void {
	if (isDemo(account) && aiCategorizationEnabled) throw needsRealAccount();
}

export function emailOf({email}: Pick<Account, 'email'>): string {
	if (email === null) throw needsRealAccount();
	return email;
}

export function passwordOf({password}: Pick<Account, 'password'>): string {
	if (password === null) throw needsRealAccount();
	return password;
}

@Injectable()
export class DemoLocks {
	constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

	async ensureRealAccount(accountId: Account['id']): Promise<void> {
		if (await this.dataSource.getRepository(Account).existsBy({id: accountId, ...IS_DEMO}))
			throw needsRealAccount();
	}
}
