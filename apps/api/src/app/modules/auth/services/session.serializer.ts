import {Injectable} from '@nestjs/common';
import {PassportSerializer} from '@nestjs/passport';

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
		let account: Account | null;
		try {
			account = await this.accountService.findByIdIfExists(id);
		} catch (error) {
			return done(error as Error, false);
		}
		done(null, account ?? false);
	}
}
