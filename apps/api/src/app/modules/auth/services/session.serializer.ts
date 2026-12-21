import {Injectable} from '@nestjs/common';
import {PassportSerializer} from '@nestjs/passport';

import {WispError} from '@core/errors/wisp-error';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';

type SerializeDoneCallback = (err: Error | null, id: Account['id']) => void;
type DeserializeDoneCallback = (err: unknown, account: Account | false) => void;

@Injectable()
export class SessionSerializer extends PassportSerializer {
	constructor(private readonly accountService: AccountService) {
		super();
	}

	serializeUser(account: Account, done: SerializeDoneCallback) {
		done(null, account.id);
	}

	async deserializeUser(id: Account['id'], done: DeserializeDoneCallback) {
		let account: Account;
		try {
			account = await this.accountService.findById(id);
		} catch (error) {
			if (error instanceof WispError && error.code === 'account_not_found') return done(null, false);
			return done(error, false);
		}
		done(null, account);
	}
}
