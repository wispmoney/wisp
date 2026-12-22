import argon2 from 'argon2';

import {SEEDED_ACCOUNTS} from '../../scripts/seed-data/seed-accounts';

describe('seeded accounts', () => {
	it.each(SEEDED_ACCOUNTS)(
		'%s: the stored hash matches the password',
		async (_name, _email, password, passwordHash) => {
			expect(await argon2.verify(passwordHash, password)).toBe(true);
		},
	);
});
