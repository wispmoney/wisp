import {Injectable} from '@nestjs/common';
import {PassportSerializer} from '@nestjs/passport';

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
		} catch {
			return done(null, false);
		}
		done(null, account);
	}
}
