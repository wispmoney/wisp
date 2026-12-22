import {Injectable} from '@nestjs/common';
import {PassportSerializer} from '@nestjs/passport';

import {authError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';

type SerializeDoneCallback = (err: Error | null, id: Account['id']) => void;
type DeserializeDoneCallback = (err: Error | null, account: Account | false) => void;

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
		} catch {
			return done(authError(401, 'session_expired'), false);
		}
		done(null, account);
	}
}
