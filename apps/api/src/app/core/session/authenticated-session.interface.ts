import {SessionData} from 'express-session';

import {Account} from '@modules/account/account.entity';

export interface AuthenticatedSession extends SessionData {
	passport?: {
		user?: Account['id'];
	};
	/** The account's session generation when this session signed in. Sessions saved before generations existed have none. */
	generation?: number;
	/** Set when this session signed in, or turned two-factor authentication on, with an authenticator code. */
	twoFactorPassed?: boolean;
	metadata?: {
		ip: string;
		deviceType: string;
		browserType: string;
		name: string;
		location: string;
		createdAt: string;
		lastSeenAt: string;
	};
}
