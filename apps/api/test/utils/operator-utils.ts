import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {createVerifiedAccount} from './auth-utils';
import {MAILPIT_API_URL} from './email-utils';
import {enableTwoFactor} from './two-factor-utils';

/**
 * A new operator account, not counted, signed in with a session that turned two-factor authentication on, which the operator
 * routes accept as a passed two-factor authentication.
 */
export async function signedInOperator(
	app: INestApplication,
): Promise<Awaited<ReturnType<typeof createVerifiedAccount>>> {
	const operator = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
	await app
		.get<Repository<Account>>(getRepositoryToken(Account))
		.update({id: operator.id}, {isOperator: true, notCounted: true});
	await enableTwoFactor(operator.agent, operator.credentials.password);
	return operator;
}
