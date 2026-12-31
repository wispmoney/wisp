import {Module} from '@nestjs/common';

import {BankingModule} from '@modules/banking/banking.module';

import {ExampleAccountService} from './example-account.service';

@Module({
	imports: [BankingModule],
	providers: [ExampleAccountService],
	exports: [ExampleAccountService],
})
export class ExampleAccountModule {}
