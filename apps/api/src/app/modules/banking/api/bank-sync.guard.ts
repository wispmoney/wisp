import {CanActivate, ExecutionContext, Injectable} from '@nestjs/common';
import {Request} from 'express';

import {Account} from '@modules/account/account.entity';

import {BankSyncNotEnabledError} from '../errors/bank-sync-not-enabled.error';

@Injectable()
export class BankSyncGuard implements CanActivate {
	canActivate(context: ExecutionContext): boolean {
		const account = context.switchToHttp().getRequest<Request>().user as Account;
		if (!account.bankSyncEnabled) throw new BankSyncNotEnabledError();
		return true;
	}
}
