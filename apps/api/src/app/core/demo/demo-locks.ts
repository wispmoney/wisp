import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import {
	type AccountUpdateRequest,
	type ChangeRoute,
	DEMO_ERROR_MESSAGES,
	DEMO_REFUSED_CODE,
	demoMayDo,
	demoMaySave,
} from '@wisp/contracts';
import type {Request} from 'express';
import {DataSource} from 'typeorm';

import {WispError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';
import {IS_DEMO, isDemo} from '@modules/account/demo-account';

const demoError = WispError.family(DEMO_ERROR_MESSAGES);
const needsRealAccount = () => demoError(403, DEMO_REFUSED_CODE);

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function ensureOpenToDemo(account: Account, request: Request): void {
	if (!isDemo(account) || READS.has(request.method)) return;
	const {path} = request.route as {path: string};
	if (!demoMayDo(`${request.method} ${path}` as ChangeRoute)) throw needsRealAccount();
}

export function ensureDemoMaySave(account: Account, update: AccountUpdateRequest): void {
	if (isDemo(account) && !demoMaySave(update)) throw needsRealAccount();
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
