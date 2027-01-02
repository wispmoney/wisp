import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {RedisModule} from '@core/redis/redis.module';
import {SessionModule} from '@core/session/session.module';
import {Account} from '@modules/account/account.entity';
import {AccountModule} from '@modules/account/account.module';
import {ExampleAccountModule} from '@modules/example-account/example-account.module';

import {EXAMPLE_ANSWERS_QUEUE} from './example-answers-queue.constants';
import {ExampleAnswersController} from './example-answers.controller';
import {ExampleAnswersProcessor} from './example-answers.processor';
import {ExampleAnswersService} from './example-answers.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([Account]),
		BullModule.registerQueue({name: EXAMPLE_ANSWERS_QUEUE}),
		RedisModule,
		SessionModule,
		AccountModule,
		ExampleAccountModule,
	],
	providers: [ExampleAnswersService, ExampleAnswersProcessor],
	controllers: [ExampleAnswersController],
	exports: [ExampleAnswersService],
})
export class ExampleAnswersModule {}
