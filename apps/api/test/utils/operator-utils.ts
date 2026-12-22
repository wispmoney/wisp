import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {TestOwner, createOwner} from './owner';
import {enableTwoFactor} from './two-factor-utils';

export async function signedInOperator(app: INestApplication): Promise<TestOwner> {
	const operator = await createOwner();
	await app
		.get<Repository<Account>>(getRepositoryToken(Account))
		.update({id: operator.id}, {isOperator: true, notCounted: true});
	await enableTwoFactor(operator.agent, operator.credentials.password);
	return operator;
}
