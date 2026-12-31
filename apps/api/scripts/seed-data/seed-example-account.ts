import {INestApplicationContext} from '@nestjs/common';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {ExampleAccountService} from '@modules/example-account/example-account.service';

import {confirmSeededEuroAccount} from './seed-accounts';
import {EXAMPLE_ACCOUNT_EMAIL} from './seed.constants';

export async function seedExampleAccount(app: INestApplicationContext) {
	const {id} = await confirmSeededEuroAccount(app, EXAMPLE_ACCOUNT_EMAIL);
	await app.get(ExampleAccountService).load(id, dateInAppTimeZone(new Date()));
}
