import {CanActivate, ExecutionContext, Injectable} from '@nestjs/common';
import {Request} from 'express';

import {Account} from '@modules/account/account.entity';

import {BankSyncNotEnabledException} from '../errors/bank-sync-not-enabled.exception';

/** Connecting a bank, the bank list and refresh need the bank-sync capability. Runs after `AuthGuard`. */
@Injectable()
export class BankSyncGuard implements CanActivate {
	canActivate(context: ExecutionContext): boolean {
		const account = context.switchToHttp().getRequest<Request>().user as Account;
		if (!account.bankSyncEnabled) throw new BankSyncNotEnabledException();
		return true;
	}
}
