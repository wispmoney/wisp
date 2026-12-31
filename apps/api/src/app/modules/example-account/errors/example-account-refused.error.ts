export class ExampleAccountRefusedError extends Error {
	constructor(reason: 'no-account' | 'has-bank-accounts') {
		super(
			reason === 'no-account'
				? 'The example account needs an existing Wisp account'
				: 'The example account only fills a Wisp account without bank accounts',
		);
		this.name = 'ExampleAccountRefusedError';
	}
}
